package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Only catalogued, user-maintained manifests can be opened. The webview and
// the model cannot specify a write destination or supply replacement bytes.
type skillEditor struct {
	mu       sync.Mutex
	entries  map[string]string
	projects map[string]bool
	pending  *skillDraft
}
type SkillPreview struct {
	Path, Text, Stamp string
	Tokens            int
	Official          bool
	Last              *SkillRevision
	// Latest backup for this catalogued file and how many backups exist.
	// They are derived on read and never stored inside the backup JSON.
	Backup  string
	Backups int
}
type SkillRevision struct {
	At                   int64
	OldTokens, NewTokens int
	Current, Restored    bool
}
type savedSkill struct {
	SkillRevision
	Original []byte
	After    string
	Name     string
}
type SkillChange struct{ Before, After, Why string }
type SkillPlan struct {
	Summary       string
	Changes       []SkillChange
	Token, Result string
	Tokens        int
	Restore       bool
}
type skillDraft struct {
	key, path, original string
	plan                SkillPlan
}

var (
	errUnlisted = errors.New("skill_unavailable")
	errChanged  = errors.New("skill_changed")
	errProposal = errors.New("invalid_proposal")
	errBackup   = errors.New("backup_failed")
)

func digest(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func backupRoot() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", errBackup
	}
	return filepath.Join(base, "Tracefold", "skill-backups"), nil
}

func revisionDir(path string) (string, error) {
	base, err := backupRoot()
	return filepath.Join(base, digest(path)), err
}

func latestRevision(path string) (savedSkill, error) {
	dir, err := revisionDir(path)
	if err != nil {
		return savedSkill{}, err
	}
	return readRevision(dir)
}

func readRevision(dir string) (savedSkill, error) {
	files, err := os.ReadDir(dir)
	if err != nil {
		return savedSkill{}, err
	}
	for i := len(files) - 1; i >= 0; i-- {
		f := files[i]
		if !f.Type().IsRegular() || filepath.Ext(f.Name()) != ".json" {
			continue
		}
		info, err := f.Info()
		if err != nil || info.Size() > 300<<10 {
			return savedSkill{}, errBackup
		}
		b, err := os.ReadFile(filepath.Join(dir, f.Name()))
		var s savedSkill
		if err != nil || json.Unmarshal(b, &s) != nil || s.At <= 0 || len(s.Original) == 0 || !utf8.Valid(s.Original) {
			return s, errBackup
		}
		return s, nil
	}
	return savedSkill{}, errBackup
}

func (ed *skillEditor) index(catalog []SkillSize) {
	ed.mu.Lock()
	defer ed.mu.Unlock()
	ed.indexLocked(catalog)
}
func (ed *skillEditor) indexLocked(catalog []SkillSize) {
	ed.entries = map[string]string{}
	ed.projects = map[string]bool{}
	ed.pending = nil
	for i, m := range catalog {
		path := filepath.Clean(filepath.FromSlash(m.Path))
		if !filepath.IsAbs(path) || !strings.EqualFold(filepath.Base(path), "SKILL.md") || m.Bytes > 192<<10 {
			continue
		}
		official := m.Official || officialSkillPath(path)
		if official {
			// Official built-in / plugin files are editable with an explicit
			// risk confirmation in the UI. They still must live in an official
			// package path and be a plain regular file.
			if !officialSkillPath(path) {
				continue
			}
		} else {
			if !m.direct {
				continue
			}
			dir := filepath.Dir(filepath.Dir(path))
			if filepath.Base(dir) != "skills" {
				continue
			}
			// Skip packaged, built-in and system manifests. Directory aliases are
			// shown in analytics but must be edited at their original installation.
			switch filepath.Base(filepath.Dir(dir)) {
			case ".codex", ".agents", ".agent", "antigravity", "antigravity-cli", "config":
			default:
				continue
			}
		}
		if !plainManifest(path) {
			continue
		}
		key := digest(path)
		ed.entries[key] = path
		ed.projects[key] = m.Project != ""
		catalog[i].Official = official
		catalog[i].EditID = key
		if last, err := latestRevision(path); err == nil {
			catalog[i].Updated = last.At
			catalog[i].State = "changed"
			if text, err := readManifest(path); err == nil {
				catalog[i].State = revisionState(last, text)
				if m.Project != "" && catalog[i].State != "changed" {
					rememberProject(path)
				}
			}
		}
	}
}

func plainManifest(path string) bool {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 192<<10 {
		return false
	}
	for p := filepath.Dir(path); ; p = filepath.Dir(p) {
		info, err := os.Lstat(p)
		if err != nil || !info.IsDir() || info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			return false
		}
		if filepath.Dir(p) == p {
			break
		}
	}
	return true
}

func readManifest(path string) (string, error) {
	if path == "" || !plainManifest(path) {
		return "", errUnlisted
	}
	f, err := os.Open(path)
	if err != nil {
		return "", errUnlisted
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, (192<<10)+1))
	if err != nil || len(b) > 192<<10 || len(b) == 0 || !utf8.Valid(b) || bytes.ContainsRune(b, 0) {
		return "", errUnlisted
	}
	return string(b), nil
}

// backupSummary returns the newest backup file and the number of backups kept
// for a catalogued skill path. os.ReadDir sorts by name, so the timestamped
// files are in write order. Paths always come from revisionDir (app-owned).
func backupSummary(path string) (string, int, error) {
	dir, err := revisionDir(path)
	if err != nil {
		return "", 0, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", 0, errBackup
	}
	file, count := "", 0
	for _, e := range entries {
		if e.Type().IsRegular() && filepath.Ext(e.Name()) == ".json" {
			file, count = filepath.Join(dir, e.Name()), count+1
		}
	}
	if count == 0 {
		return "", 0, errBackup
	}
	return file, count, nil
}

func (d *Desktop) PreviewSkill(key string) (SkillPreview, error) {
	ed := &d.editor
	ed.mu.Lock()
	defer ed.mu.Unlock()
	ed.pending = nil
	path := ed.entries[key]
	s, err := readManifest(path)
	if err != nil {
		return SkillPreview{}, err
	}
	v := SkillPreview{Path: path, Text: s, Stamp: digest(s), Tokens: estimate(s), Official: officialSkillPath(path)}
	if last, err := latestRevision(path); err == nil {
		last.Current = last.After == v.Stamp
		v.Last = &last.SkillRevision
		if file, count, err := backupSummary(path); err == nil {
			v.Backup, v.Backups = file, count
		}
	}
	return v, nil
}

// OpenBackupFolder reveals the newest backup of a catalogued skill in the
// system file manager. The location is derived from the edit key issued by
// the catalog index; the page cannot pass an arbitrary path.
func (d *Desktop) OpenBackupFolder(key string) error {
	d.editor.mu.Lock()
	path := d.editor.entries[key]
	d.editor.mu.Unlock()
	if path == "" {
		return errUnlisted
	}
	file, _, err := backupSummary(path)
	if err != nil {
		return err
	}
	return revealFile(file)
}

// Reconstruct disjoint literal edits against the original, never sequential
// model-generated patches. No model input is interpreted as a command.
func parseSkillPlan(answer, original string) (SkillPlan, error) {
	var reply struct {
		Summary, Description string
		Changes              []SkillChange
	}
	answer = strings.TrimSpace(answer)
	if strings.HasPrefix(answer, "```") {
		_, answer, _ = strings.Cut(answer, "\n")
		answer = strings.TrimSuffix(answer, "```")
	}
	if json.Unmarshal([]byte(answer), &reply) != nil || len(reply.Changes) > 6 {
		return SkillPlan{}, errProposal
	}
	text := strings.TrimPrefix(strings.ReplaceAll(original, "\r\n", "\n"), "\ufeff")
	head, body := "", text
	plan := SkillPlan{Summary: reply.Summary}
	if strings.HasPrefix(text, "---\n") {
		i := strings.Index(text, "\n---\n")
		if i < 0 {
			return plan, errProposal
		}
		head, body = text[:i+5], text[i+5:]
		if desc := strings.TrimSpace(reply.Description); desc != "" && !strings.ContainsAny(desc, "\n\r\x00") && len(desc) < 4096 {
			lines := strings.Split(head, "\n")
			for j, line := range lines {
				if !strings.HasPrefix(line, "description:") || j+1 >= len(lines) || strings.HasPrefix(lines[j+1], " ") {
					continue
				}
				old := strings.TrimSpace(strings.TrimPrefix(line, "description:"))
				if strings.HasPrefix(old, ">") || strings.HasPrefix(old, "|") || strings.Trim(old, "\"'") == desc {
					break
				}
				quoted, _ := json.Marshal(desc)
				lines[j] = "description: " + string(quoted)
				plan.Changes = append(plan.Changes, SkillChange{Before: line, After: lines[j], Why: reply.Summary})
				head = strings.Join(lines, "\n")
				break
			}
		}
	}
	type edit struct {
		pos    int
		change SkillChange
	}
	var edits []edit
	for _, c := range reply.Changes {
		c.Before = strings.ReplaceAll(c.Before, "\r\n", "\n")
		c.After = strings.ReplaceAll(c.After, "\r\n", "\n")
		if strings.TrimSpace(c.Before) == "" || strings.Count(body, c.Before) != 1 || c.Before == c.After || strings.ContainsAny(c.After, "\x00\r") {
			return plan, errProposal
		}
		edits = append(edits, edit{strings.Index(body, c.Before), c})
	}
	sort.Slice(edits, func(i, j int) bool { return edits[i].pos < edits[j].pos })
	var result strings.Builder
	prev := 0
	for _, e := range edits {
		if e.pos < prev {
			return plan, errProposal
		}
		result.WriteString(body[prev:e.pos])
		result.WriteString(e.change.After)
		prev = e.pos + len(e.change.Before)
		plan.Changes = append(plan.Changes, e.change)
	}
	result.WriteString(body[prev:])
	if len(plan.Changes) == 0 || strings.TrimSpace(result.String()) == "" || head == "" && strings.HasPrefix(result.String(), "---\n") {
		return plan, errProposal
	}
	plan.Result = head + result.String()
	if strings.Contains(original, "\r\n") {
		plan.Result = strings.ReplaceAll(plan.Result, "\n", "\r\n")
	}
	if strings.HasPrefix(original, "\ufeff") {
		plan.Result = "\ufeff" + plan.Result
	}
	if len(plan.Result) > 192<<10 || plan.Result == original {
		return plan, errProposal
	}
	plan.Tokens = estimate(plan.Result)
	return plan, nil
}

func (ed *skillEditor) stage(key, stamp string, plan SkillPlan) (SkillPlan, error) {
	ed.mu.Lock()
	defer ed.mu.Unlock()
	path := ed.entries[key]
	now, err := readManifest(path)
	if err != nil || digest(now) != stamp {
		return SkillPlan{}, errChanged
	}
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return SkillPlan{}, err
	}
	plan.Token = fmt.Sprintf("%x", b)
	ed.pending = &skillDraft{key, path, now, plan}
	return plan, nil
}
func (d *Desktop) PrepareRestore(key, stamp string) (SkillPlan, error) {
	view, err := d.PreviewSkill(key)
	if err != nil || view.Stamp != stamp {
		return SkillPlan{}, errChanged
	}
	last, err := latestRevision(view.Path)
	if err != nil || last.After != stamp || last.Restored {
		return SkillPlan{}, errChanged
	}
	old := string(last.Original)
	return d.editor.stage(key, stamp, SkillPlan{Result: old, Tokens: estimate(old), Restore: true, Changes: []SkillChange{{Before: view.Text, After: old}}})
}
func (d *Desktop) DiscardSkillPlan() {
	d.editor.mu.Lock()
	d.editor.pending = nil
	d.editor.mu.Unlock()
}

func (d *Desktop) ApplySkill(token string) (SkillRevision, error) {
	ed := &d.editor
	ed.mu.Lock()
	defer ed.mu.Unlock()
	draft := ed.pending
	if draft == nil || token == "" || draft.plan.Token != token || ed.entries[draft.key] != draft.path {
		return SkillRevision{}, errChanged
	}
	ed.pending = nil
	path := draft.path
	current, err := readManifest(path)
	if err != nil || current != draft.original {
		return SkillRevision{}, errChanged
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm()&0200 == 0 {
		return SkillRevision{}, errUnlisted
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tracefold-*")
	if err != nil {
		return SkillRevision{}, errUnlisted
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.WriteString(draft.plan.Result)
	if err == nil {
		err = tmp.Chmod(info.Mode().Perm())
	}
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err != nil || closeErr != nil {
		return SkillRevision{}, errUnlisted
	}
	dir, err := revisionDir(path)
	if err != nil || os.MkdirAll(dir, 0700) != nil {
		return SkillRevision{}, errBackup
	}
	when := time.Now()
	rev := SkillRevision{At: when.UnixMilli(), OldTokens: estimate(current), NewTokens: draft.plan.Tokens, Current: true, Restored: draft.plan.Restore}
	backup := filepath.Join(dir, fmt.Sprintf("%020d.json", when.UnixNano()))
	file, err := os.OpenFile(backup, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return SkillRevision{}, errBackup
	}
	err = json.NewEncoder(file).Encode(savedSkill{rev, []byte(current), digest(draft.plan.Result), filepath.Base(filepath.Dir(path))})
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err != nil || closeErr != nil {
		os.Remove(backup)
		return SkillRevision{}, errBackup
	}
	now, err := readManifest(path)
	if err != nil || current != now {
		os.Remove(backup)
		return SkillRevision{}, errChanged
	}
	if os.Rename(tmp.Name(), path) != nil {
		os.Remove(backup)
		return SkillRevision{}, errUnlisted
	}
	if ed.projects[draft.key] {
		rememberProject(path)
	}
	return rev, nil
}
