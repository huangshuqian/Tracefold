package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHistorySwitchAndRestart(t *testing.T) {
	d, _, v := skillFixture(t)
	base := filepath.Dir(filepath.Dir(filepath.Dir(filepath.Dir(v.Path))))
	home := filepath.Join(base, ".codex")
	path := filepath.Join(home, "skills", "recipe-summary", "SKILL.md")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(v.Text), 0600); err != nil {
		t.Fatal(err)
	}
	catalog := []SkillSize{{direct: true, Path: path}}
	d.editor.index(catalog)
	key := catalog[0].EditID
	plan, err := parseSkillPlan(`{"changes":[{"before":"Next, write","after":"Write"}]}`, v.Text)
	if err != nil {
		t.Fatal(err)
	}
	draft, err := d.editor.stage(key, v.Stamp, plan)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.ApplySkill(draft.Token); err != nil {
		t.Fatal(err)
	}

	// Fresh process, only the other agent's copy listed.
	d = &Desktop{}
	other := []SkillSize{{direct: true, Path: v.Path}}
	installed := map[string]string{"codex": home}
	h := d.editor.history(other, installed)
	if len(h) != 1 || h[0].File == nil || h[0].File.State != "optimized" || h[0].File.EditID != key || other[0].State != "" {
		t.Fatal("history lost or assigned to other copy", h)
	}
	p, err := d.PreviewSkill(key)
	if err != nil || !p.Last.Current {
		t.Fatal("wrong preview", err)
	}
	restore, err := d.PrepareRestore(key, p.Stamp)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.ApplySkill(restore.Token); err != nil {
		t.Fatal(err)
	}
	h = d.editor.history(catalog, installed)
	if len(h) != 0 || catalog[0].State != "restored" {
		t.Fatal("duplicate or stale state")
	}
	if err := os.WriteFile(path, []byte("external"), 0600); err != nil {
		t.Fatal(err)
	}
	h = d.editor.history(other, installed)
	if h[0].File.State != "changed" {
		t.Fatal("external change missing")
	}
	h = d.editor.history(other, nil)
	if h[0].Name != "recipe-summary" || h[0].File != nil {
		t.Fatal("missing file should be historical only")
	}
	if _, err = d.PreviewSkill(key); err == nil {
		t.Fatal("orphaned history opened")
	}
	if historyName(savedSkill{Original: []byte(exampleSkill)}) != "recipe-summary" {
		t.Fatal("legacy name lost")
	}
}

func TestProjectHistoryAcrossAgents(t *testing.T) {
	d, key, v := skillFixture(t)
	plan, err := parseSkillPlan(`{"changes":[{"before":"Next, write","after":"Write"}]}`, v.Text)
	if err != nil {
		t.Fatal(err)
	}
	draft, err := d.editor.stage(key, v.Stamp, plan)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.ApplySkill(draft.Token); err != nil {
		t.Fatal(err)
	}
	// Migrate the old path-only digest when Codex identifies the project.
	catalog := []SkillSize{{direct: true, Path: v.Path, Project: filepath.Dir(v.Path)}}
	d.editor.history(catalog, nil)
	var fresh skillEditor
	h := fresh.history(nil, nil)
	if len(h) != 1 || h[0].File == nil || h[0].File.State != "optimized" || h[0].File.EditID != key {
		t.Fatal("project edit missing after restart")
	}
	dir, _ := revisionDir(v.Path)
	if err := os.WriteFile(filepath.Join(dir, "manifest.path"), []byte(v.Path+".other"), 0600); err != nil {
		t.Fatal(err)
	}
	if h := fresh.history(nil, nil); len(h) != 1 || h[0].File != nil {
		t.Fatal("invalid path accepted")
	}
}

func TestLocalHistoryCounts(t *testing.T) {
	if os.Getenv("TRACEFOLD_LOCAL_HISTORY") != "1" {
		t.Skip("opt-in local history migration, counts only")
	}
	for _, source := range []string{"codex", "antigravity", "agy", "all"} {
		d := newDesktop()
		keys := []string{source}
		if source == "all" {
			keys = []string{"codex", "antigravity", "agy"}
		}
		a := d.Analyze(keys)
		counts := map[string]int{}
		for _, m := range a.Catalog {
			if m.Updated > 0 {
				for _, other := range a.Catalog {
					if other.Updated == 0 && strings.EqualFold(other.Path, m.Path) {
						counts["caseCollision"]++
					}
				}
				counts[m.State]++
				if m.Project != "" {
					counts["workspace"]++
				} else {
					counts[m.Scope]++
				}
			}
		}
		for _, h := range a.History {
			if h.File != nil {
				counts[h.File.State]++
			} else {
				counts["unmatched"]++
			}
		}
		t.Log(source, counts)
	}
}
