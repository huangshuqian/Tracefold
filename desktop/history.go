package main

import (
	"os"
	"path/filepath"
	"strings"
)

// History is independent of the selected logs. The original text and model
// output never supply a path. Entries without a verified file are read-only.
type SkillHistory struct {
	Name     string
	At       int64
	Restored bool
	File     *SkillSize
}

func historyName(s savedSkill) string {
	if s.Name != "" {
		return s.Name
	}
	// Older backups have no display name. Extract only a one-line YAML name.
	text := strings.TrimPrefix(strings.ReplaceAll(string(s.Original), "\r\n", "\n"), "\ufeff")
	if strings.HasPrefix(text, "---\n") {
		for _, line := range strings.Split(text[4:], "\n") {
			if line == "---" {
				break
			}
			if name, ok := strings.CutPrefix(line, "name:"); ok {
				return strings.Trim(strings.TrimSpace(name), "'\"")
			}
		}
	}
	return ""
}

// Older backups contain only a path digest. Remember the association when
// that exact manifest is observed in a project's own installation directory.
func projectManifest(path string) bool {
	if !filepath.IsAbs(path) || filepath.Clean(path) != path || strings.HasPrefix(filepath.ToSlash(path), "//") ||
		!strings.EqualFold(filepath.Base(path), "SKILL.md") {
		return false
	}
	dir := filepath.Dir(filepath.Dir(path))
	if filepath.Base(dir) != "skills" {
		return false
	}
	switch filepath.Base(filepath.Dir(dir)) {
	case ".codex", ".agents", ".agent":
		return true
	}
	return false
}

func rememberProject(path string) {
	if !projectManifest(path) {
		return
	}
	dir, err := revisionDir(path)
	if err != nil {
		return
	}
	f, err := os.OpenFile(filepath.Join(dir, "manifest.path"), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return
	}
	_, _ = f.WriteString(path)
	_ = f.Close()
}

func knownProject(dir, key string) string {
	file := filepath.Join(dir, "manifest.path")
	info, err := os.Lstat(file)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 32768 {
		return ""
	}
	raw, err := os.ReadFile(file)
	path := string(raw)
	if err != nil || digest(path) != key || !projectManifest(path) {
		return ""
	}
	return path
}

func (ed *skillEditor) history(catalog []SkillSize, installed map[string]string) []SkillHistory {
	ed.mu.Lock()
	defer ed.mu.Unlock()
	ed.indexLocked(catalog)
	base, err := backupRoot()
	if err != nil {
		return nil
	}
	entries, _ := os.ReadDir(base)
	missing := map[string]savedSkill{}
	for _, e := range entries {
		if !e.IsDir() || len(e.Name()) != 64 || ed.entries[e.Name()] != "" {
			continue
		}
		if last, err := readRevision(filepath.Join(base, e.Name())); err == nil {
			missing[e.Name()] = last
		}
	}
	if len(missing) == 0 {
		return nil
	}

	dirs := map[string]string{}
	for k, root := range installed {
		scope := map[string]string{"codex": "Codex", "antigravity": "Antigravity", "agy": "Antigravity CLI"}[k]
		if scope != "" && filepath.IsAbs(root) {
			dirs[filepath.Join(root, "skills")] = scope
		}
	}
	if home, err := os.UserHomeDir(); err == nil {
		dirs[filepath.Join(home, ".gemini", "config", "skills")] = "Gemini"
	}
	var result []SkillHistory
	recoverFile := func(path, scope string) {
		key := digest(path)
		last, ok := missing[key]
		if !ok {
			return
		}
		text, err := readManifest(path)
		if err != nil {
			return
		}
		m := measureSkill(text)
		m.Scope, m.Path, m.EditID, m.Updated = scope, filepath.ToSlash(path), key, last.At
		m.Official = officialSkillPath(path)
		m.State = revisionState(last, text)
		ed.entries[key] = path
		result = append(result, SkillHistory{filepath.Base(filepath.Dir(path)), last.At, last.Restored, &m})
		delete(missing, key)
	}
	for key := range missing {
		if path := knownProject(filepath.Join(base, key), key); path != "" {
			recoverFile(path, "shared")
		}
	}
	for dir, scope := range dirs {
		if len(missing) == 0 {
			break
		}
		items, _ := os.ReadDir(dir)
		for _, item := range items {
			if !item.IsDir() {
				continue
			}
			recoverFile(filepath.Join(dir, item.Name(), "SKILL.md"), scope)
		}
	}
	for _, last := range missing {
		result = append(result, SkillHistory{historyName(last), last.At, last.Restored, nil})
	}
	return result
}

func revisionState(last savedSkill, text string) string {
	if digest(text) != last.After {
		return "changed"
	}
	if last.Restored {
		return "restored"
	}
	return "optimized"
}
