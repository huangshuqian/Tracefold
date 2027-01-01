package main

import (
	"encoding/json"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"unicode/utf8"
)

var (
	commandLiteral = regexp.MustCompile("(?:\\bcmd[\\x22']?\\s*:|eval\\(load\\([^)]*\\)\\)\\()\\s*[\"'\\x60]")
	readCommand    = regexp.MustCompile("(?i)(?:^|[\\s;({|\\x60\"'=])(?:get-content|cat|head|tail|more|gc|type|bat|sed|readfile(?:sync)?|read_file)\\b(?:[\\t ]+|\\()[^;|\\r\\n\\x60]+")
	skillPath      = regexp.MustCompile(`(?i)(?:^|/)(?:skills/)(?:\.system/)?[^/"'<>:|?*\r\n]+/skill\.md$`)
	filePart       = regexp.MustCompile("(?i)'([^'\\r\\n]+/skill\\.md)'|\"([^\"\\r\\n]+/skill\\.md)\"|([^\\s\"',()\\x60]+/skill\\.md)\\b")
	variableRead   = regexp.MustCompile(`(?i)(\$[\w]+)\s*=\s*["']([^"']+/skill\.md)["']`)
)

func cleanSkill(path string) string {
	path = strings.Trim(strings.TrimSpace(path), "\"'")
	path = strings.ReplaceAll(path, "\\", "/")
	for strings.Contains(path, "//") && !strings.HasPrefix(path, "file:") {
		path = strings.ReplaceAll(path, "//", "/")
	}
	if !skillPath.MatchString(path) || len(path) > 2048 {
		return ""
	}
	for _, prefix := range []string{"$env:userprofile/", "$home/", "%userprofile%/", "~/"} {
		if strings.HasPrefix(strings.ToLower(path), prefix) {
			if home, err := os.UserHomeDir(); err == nil {
				path = filepath.ToSlash(home) + "/" + path[len(prefix):]
			}
			break
		}
	}
	return path
}

func (a *activity) tool(name, input string, raw json.RawMessage) {
	var args struct {
		Path, File, AbsolutePath, Cmd, Command string
		FilePath                               string `json:"file_path"`
	}
	if len(raw) > 0 {
		if raw[0] == '"' {
			var s string
			_ = json.Unmarshal(raw, &s)
			raw = []byte(s)
		}
		_ = json.Unmarshal(raw, &args)
	}
	switch name {
	case "read_file", "view_file", "Read":
		a.reads++
		for _, p := range []string{args.Path, args.FilePath, args.AbsolutePath, args.File} {
			if path := cleanSkill(p); path != "" {
				a.skills = append(a.skills, path)
				break
			}
		}
		return
	case "exec", "exec_command", "shell_command", "shell", "js", "run_command":
	default:
		return
	}
	if input == "" {
		input = args.Cmd + " " + args.Command
	}
	if strings.Contains(input, "*** Begin Patch") {
		return
	}
	// A custom exec call can contain a whole JS program, including code being
	// written to disk. Inspect command arguments, not arbitrary string literals.
	if (name == "exec" || name == "js") && (strings.Contains(input, "eval(load(") || strings.Contains(input, "exec_command(") || strings.Contains(input, "apply_patch(") || strings.Contains(input, "String.raw")) {
		for _, loc := range commandLiteral.FindAllStringIndex(input, -1) {
			start := loc[1]
			quote := input[start-1]
			for i := start; i < len(input); i++ {
				if input[i] == '\\' {
					i++
					continue
				}
				if input[i] == quote {
					a.shell(input[start:i])
					break
				}
			}
		}
		return
	}
	a.shell(input)
}

func (a *activity) shell(input string) {
	input = strings.NewReplacer("\\\\", "/", "\\\"", "\"", "\\", "/").Replace(input)
	for _, cmd := range readCommand.FindAllString(input, -1) {
		a.reads++
		for _, match := range filePart.FindAllStringSubmatch(cmd, -1) {
			if p := cleanSkill(match[1] + match[2] + match[3]); p != "" {
				a.skills = append(a.skills, p)
			}
		}
		if strings.Contains(cmd, "$") {
			for _, m := range variableRead.FindAllStringSubmatch(input, -1) {
				if p := cleanSkill(m[2]); p != "" && strings.Contains(cmd, m[1]) {
					a.skills = append(a.skills, p)
				}
			}
		}
	}
}

type SkillSize struct {
	State                                                       string
	direct                                                      bool
	Official                                                    bool
	EditID                                                      string
	Updated                                                     int64
	Path, Scope, Project                                        string
	Bytes, Description, Body, DescriptionEstimate, BodyEstimate int
}

// officialSkillPath marks built-in and plugin packages that travel with a tool
// (or are managed by its update mechanism) rather than user-owned skills.
func officialSkillPath(path string) bool {
	p := "/" + strings.ToLower(filepath.ToSlash(path)) + "/"
	return strings.Contains(p, "/skills/.system/") ||
		strings.Contains(p, "/builtin/skills/") ||
		strings.Contains(p, "/plugins/cache/") ||
		strings.Contains(p, "/config/plugins/")
}

func estimate(s string) int {
	// Approximate text weight only, without loading a remote tokenizer.
	ascii, other := 0, 0
	for _, ch := range s {
		if ch < 128 {
			ascii++
		} else {
			other++
		}
	}
	return (ascii+3)/4 + other
}
func measureSkill(text string) SkillSize {
	size := SkillSize{Bytes: len(text)}
	text = strings.TrimPrefix(strings.ReplaceAll(text, "\r\n", "\n"), "\ufeff")
	body, desc := text, ""
	if strings.HasPrefix(text, "---\n") {
		lines := strings.Split(text, "\n")
		reading := false
		for i, line := range lines[1:] {
			if line == "---" {
				body = strings.Join(lines[i+2:], "\n")
				break
			}
			if strings.HasPrefix(line, "description:") {
				reading = true
				desc = strings.Trim(strings.TrimSpace(strings.TrimPrefix(line, "description:")), "\"'")
				if desc == "|" || desc == ">" || desc == ">-" || desc == "|-" {
					desc = ""
				}
			} else if reading && strings.HasPrefix(line, " ") {
				desc += " " + strings.TrimSpace(line)
			} else if strings.TrimSpace(line) != "" {
				reading = false
			}
		}
	}
	desc = strings.TrimSpace(desc)
	size.Description = utf8.RuneCountInString(desc)
	size.Body = utf8.RuneCountInString(body)
	size.DescriptionEstimate = estimate(desc)
	size.BodyEstimate = estimate(body)
	return size
}

// Only enumerate installation roots. A path mentioned by a tool is never
// opened, even if it ends in SKILL.md. Analysis only returns sizes and paths.
func (a *Analysis) inventory(roots map[string]string) {
	home, err := os.UserHomeDir()
	if err != nil {
		a.CatalogErrors++
		return
	}
	dirs := map[string]string{}
	if len(roots) > 0 {
		dirs[filepath.Join(home, ".agents", "skills")] = "shared"
	}
	for key, root := range roots {
		base := filepath.Dir(root)
		if key == "codex" || key == "archive" {
			dirs[filepath.Join(base, "skills")] = "Codex"
			dirs[filepath.Join(base, "plugins", "cache")] = "Codex"
		} else {
			scope := "Antigravity"
			if key == "agy" {
				scope += " CLI"
			}
			dirs[filepath.Join(base, "skills")] = scope
			dirs[filepath.Join(base, "builtin", "skills")] = scope
			dirs[filepath.Join(home, ".gemini", "config", "skills")] = "Gemini"
			dirs[filepath.Join(home, ".gemini", "config", "plugins")] = "Gemini"
		}
	}
	projects := map[string]string{}
	for _, session := range a.Sessions {
		path := session.Project
		if strings.HasPrefix(path, "file:///") {
			u, err := url.Parse(path)
			if err != nil || u.Host != "" {
				continue
			}
			path = u.Path
			if runtime.GOOS == "windows" {
				path = strings.TrimPrefix(path, "/")
			}
		}
		path = filepath.FromSlash(path)
		if !filepath.IsAbs(path) || strings.HasPrefix(filepath.ToSlash(path), "//") || strings.EqualFold(filepath.Clean(path), home) {
			continue
		}
		for _, name := range []string{".agents", ".agent", ".codex"} {
			p := filepath.Join(path, name, "skills")
			dirs[p] = "shared"
			if name == ".codex" {
				dirs[p] = "Codex"
			}
			projects[p] = session.Project
		}
	}
	for dir, scope := range dirs {
		filepath.WalkDir(dir, func(p string, e os.DirEntry, err error) error {
			if err != nil {
				if !os.IsNotExist(err) {
					a.CatalogErrors++
				}
				return nil
			}
			if e.IsDir() {
				if e.Name() == ".git" || e.Name() == "node_modules" {
					return filepath.SkipDir
				}
				return nil
			}
			// Explicitly installed directory links may point to shared skills.
			// Inspect only their immediate manifest, never crawl the link target.
			if projects[dir] == "" && e.Type()&(os.ModeSymlink|os.ModeIrregular) != 0 && filepath.Dir(p) == dir && filepath.Base(dir) == "skills" {
				p = filepath.Join(p, "SKILL.md")
			} else if !e.Type().IsRegular() || !strings.EqualFold(e.Name(), "SKILL.md") {
				return nil
			}
			if cleanSkill(p) == "" {
				return nil
			}
			info, err := os.Lstat(p)
			if err != nil || !info.Mode().IsRegular() || info.Size() > 4<<20 {
				a.CatalogErrors++
				return nil
			}
			f, err := os.Open(p)
			if err != nil {
				a.CatalogErrors++
				return nil
			}
			content, err := io.ReadAll(io.LimitReader(f, 4<<20))
			f.Close()
			if err != nil {
				a.CatalogErrors++
				return nil
			}
			size := measureSkill(string(content))
			// Nested packages and bundled skills are for analytics only.
			size.direct = filepath.Base(dir) == "skills" && filepath.Dir(filepath.Dir(p)) == dir
			size.Path = filepath.ToSlash(p)
			size.Scope = scope
			size.Project = projects[dir]
			size.Official = officialSkillPath(p)
			a.Catalog = append(a.Catalog, size)
			return nil
		})
	}
}
