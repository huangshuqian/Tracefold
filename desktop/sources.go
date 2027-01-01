package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type Desktop struct {
	editor          skillEditor
	diagnosisCancel context.CancelFunc
	ctx             context.Context
	mu              sync.Mutex
	roots           map[string]string
	files           map[string]logFile
	generation      uint64
}

type logFile struct{ root, relative string }
type Entry struct{ Token, Path, Version string }
type ScanResult struct {
	Files  []Entry
	Failed int
}

func newDesktop() *Desktop {
	home, err := os.UserHomeDir()
	if err != nil {
		return &Desktop{roots: map[string]string{}}
	}
	config := func(env, defaultDir string) string {
		if p := os.Getenv(env); filepath.IsAbs(p) {
			return p
		}
		return filepath.Join(home, defaultDir)
	}
	roots := map[string]string{
		"antigravity": filepath.Join(home, ".gemini", "antigravity", "conversations"),
		"agy":         filepath.Join(home, ".gemini", "antigravity-cli", "conversations"),
		"codex":       filepath.Join(config("CODEX_HOME", ".codex"), "sessions"),
		"archive":     filepath.Join(config("CODEX_HOME", ".codex"), "archived_sessions"),
		"claude":      filepath.Join(config("CLAUDE_CONFIG_DIR", ".claude"), "projects"),
		"gemini":      filepath.Join(config("GEMINI_CLI_HOME", "."), ".gemini", "tmp"),
	}
	if local := os.Getenv("LOCALAPPDATA"); filepath.IsAbs(local) {
		roots["desktop"] = filepath.Join(local, "Claude-3p", "local-agent-mode-sessions")
	}
	return &Desktop{roots: roots}
}

// Only test whether known folders exist. No transcript is opened on startup.
func (d *Desktop) Sources() map[string]bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	available := map[string]bool{}
	for k, p := range d.roots {
		if strings.HasPrefix(k, "custom-") {
			continue
		}
		info, err := os.Stat(p)
		available[k] = err == nil && info.IsDir()
	}
	return available
}

func (d *Desktop) ChooseFolder() (map[string]string, error) {
	p, err := runtime.OpenDirectoryDialog(d.ctx, runtime.OpenDialogOptions{ShowHiddenFiles: true})
	if err != nil {
		return nil, errors.New("folder dialog failed")
	}
	if p == "" {
		return nil, nil
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	key := fmt.Sprintf("custom-%d", len(d.roots))
	d.roots[key] = p
	return map[string]string{"name": filepath.Base(p), "key": key}, nil
}

func matches(key, path string) bool {
	name := strings.ToLower(filepath.Base(path))
	if name == "audit.jsonl" {
		return false
	}
	jsonl := strings.HasSuffix(name, ".jsonl")
	key, _, _ = strings.Cut(key, "-")
	switch key {
	case "antigravity", "agy":
		return strings.HasSuffix(name, ".db")
	case "codex", "archive":
		return jsonl && strings.HasPrefix(name, "rollout-")
	case "claude", "desktop":
		return jsonl
	case "gemini":
		return filepath.Base(filepath.Dir(path)) == "chats" && (jsonl || strings.HasPrefix(name, "session-") && strings.HasSuffix(name, ".json"))
	case "custom":
		return jsonl || strings.HasPrefix(name, "session-") && strings.HasSuffix(name, ".json")
	}
	return false
}

// The webview can only use source names and short-lived handles from this scan.
// Never accept an absolute path from the renderer.
func (d *Desktop) Scan(keys []string) (ScanResult, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	result := ScanResult{Files: []Entry{}}
	files := map[string]logFile{}
	seen := map[string]bool{}
	d.generation++
	for _, key := range keys {
		root, ok := d.roots[key]
		if !ok {
			return result, errors.New("unknown source")
		}
		if seen[root] {
			continue
		}
		seen[root] = true
		err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				result.Failed++
				return nil
			}
			if entry.Type()&os.ModeSymlink != 0 {
				return nil
			}
			if entry.IsDir() {
				if path != root && (key == "antigravity" || key == "agy") {
					return filepath.SkipDir
				}
				if entry.Name() == ".git" || entry.Name() == "node_modules" {
					return filepath.SkipDir
				}
				return nil
			}
			if !entry.Type().IsRegular() || !matches(key, path) || seen[path] {
				return nil
			}
			stat, err := entry.Info()
			if err != nil {
				result.Failed++
				return nil
			}
			rel, err := filepath.Rel(root, path)
			if err != nil || !filepath.IsLocal(rel) {
				return nil
			}
			seen[path] = true
			token := fmt.Sprintf("%d-%d", d.generation, len(files))
			files[token] = logFile{root, rel}
			version := strconv.FormatInt(stat.Size(), 10) + "-" + strconv.FormatInt(stat.ModTime().UnixNano(), 10)
			if key == "antigravity" || key == "agy" {
				if wal, err := os.Lstat(path + "-wal"); err == nil {
					version += fmt.Sprintf("-%d-%d", wal.Size(), wal.ModTime().UnixNano())
				} else if !os.IsNotExist(err) {
					result.Failed++
					return nil
				}
			}
			result.Files = append(result.Files, Entry{token, key + "/" + filepath.ToSlash(rel), version})
			return nil
		})
		if err != nil {
			result.Failed++
		}
	}
	d.files = files
	return result, nil
}

func (d *Desktop) Usage(token string) (string, error) {
	d.mu.Lock()
	ref, ok := d.files[token]
	d.mu.Unlock()
	if !ok {
		return "", errors.New("expired file handle")
	}
	root, err := os.OpenRoot(ref.root)
	if err != nil {
		return "", errors.New("source unavailable")
	}
	defer root.Close()
	f, err := root.Open(ref.relative)
	if err != nil {
		return "", errors.New("log unavailable")
	}
	defer f.Close()
	if strings.EqualFold(filepath.Ext(ref.relative), ".db") {
		text, err := antigravityUsage(filepath.Join(ref.root, ref.relative))
		if err != nil {
			return "", errors.New("cannot read Antigravity usage")
		}
		return text, nil
	}
	return usageOnly(f, strings.EqualFold(filepath.Ext(ref.relative), ".json"))
}

func (d *Desktop) SaveReport(csv bool, body string) (bool, error) {
	ext := ".md"
	if csv {
		ext = ".csv"
	}
	p, err := runtime.SaveFileDialog(d.ctx, runtime.SaveDialogOptions{
		DefaultFilename: "Tracefold" + ext, Filters: []runtime.FileFilter{{DisplayName: "Tracefold (*" + ext + ")", Pattern: "*" + ext}},
	})
	if err != nil {
		return false, errors.New("save dialog failed")
	}
	if p == "" {
		return false, nil
	}
	if filepath.Ext(p) == "" {
		p += ext
		f, err := os.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return false, errors.New("cannot create file")
		}
		_, err = f.WriteString(body)
		if closeErr := f.Close(); err != nil || closeErr != nil {
			return false, errors.New("save failed")
		}
		return true, nil
	}
	if !strings.EqualFold(filepath.Ext(p), ext) {
		return false, errors.New("unexpected extension")
	}
	if err := os.WriteFile(p, []byte(body), 0600); err != nil {
		return false, errors.New("save failed")
	}
	return true, nil
}
