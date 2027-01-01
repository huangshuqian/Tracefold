package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const exampleSkill = "---\r\nname: recipe-summary\r\ndescription: Use this skill when asked to summarize a recipe into ingredients and steps.\r\n---\r\n# Recipe summary\r\nFirst, list ingredients with amounts and units. Keep all amounts and units in the ingredients list.\r\nNext, write the steps in order. The steps must be written in chronological order, one at a time.\r\nNever omit allergy warnings.\r\n"

func skillFixture(t *testing.T) (*Desktop, string, SkillPreview) {
	t.Helper()
	base := t.TempDir()
	for _, k := range []string{"AppData", "HOME", "XDG_CONFIG_HOME"} {
		t.Setenv(k, base)
	}
	return makeExample(t, base)
}
func makeExample(t *testing.T, base string) (*Desktop, string, SkillPreview) {
	t.Helper()
	path := filepath.Join(base, ".agents", "skills", "recipe-summary", "SKILL.md")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(exampleSkill), 0600); err != nil {
		t.Fatal(err)
	}
	d := &Desktop{ctx: context.Background()}
	catalog := []SkillSize{{Path: path, direct: true}}
	d.editor.index(catalog)
	v, err := d.PreviewSkill(catalog[0].EditID)
	if err != nil {
		t.Fatal(err)
	}
	return d, catalog[0].EditID, v
}

func TestSkillReviewAndRestore(t *testing.T) {
	d, key, v := skillFixture(t)
	if _, err := d.PreviewSkill(v.Path); err == nil {
		t.Fatal("accepted path")
	}
	plan, err := parseSkillPlan(`{"summary":"Shorten repetition","changes":[{"before":" Keep all amounts and units in the ingredients list.","after":"","why":"already specified"}]}`, v.Text)
	if err != nil {
		t.Fatal(err)
	}
	proposal, err := d.editor.stage(key, v.Stamp, plan)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = d.ApplySkill("bogus"); err == nil {
		t.Fatal("unapproved change")
	}
	if current, _ := os.ReadFile(v.Path); string(current) != exampleSkill {
		t.Fatal("premature write")
	}
	rev, err := d.ApplySkill(proposal.Token)
	if err != nil || rev.OldTokens <= rev.NewTokens {
		t.Fatal(err)
	}
	if _, err := d.ApplySkill(proposal.Token); err == nil {
		t.Fatal("replayed consent")
	}
	after, err := d.PreviewSkill(key)
	if err != nil || after.Text != plan.Result || after.Last == nil || !after.Last.Current || !strings.Contains(after.Text, "\r\n") {
		t.Fatal("wrong applied version")
	}
	revert, err := d.PrepareRestore(key, after.Stamp)
	if err != nil || revert.Result != exampleSkill {
		t.Fatal("backup mismatch", err)
	}
	if _, err := d.ApplySkill(revert.Token); err != nil {
		t.Fatal(err)
	}
	if current, _ := os.ReadFile(v.Path); string(current) != exampleSkill {
		t.Fatal("original not restored")
	}
}

func TestSkillConflictAndInvalidEdits(t *testing.T) {
	d, key, v := skillFixture(t)
	for _, reply := range []string{
		`{"changes":[{"before":"absent","after":"extra"}]}`,
		`{"changes":[{"before":"the","after":"extra"}]}`,
		`{"changes":[{"before":"name: recipe-summary","after":"name: surprise"}]}`,
		`{"changes":[{"before":"Never omit","after":"A"},{"before":"omit allergy","after":"B"}]}`,
		`{"Token":"anything","Result":"unreviewed"}`,
	} {
		if _, err := parseSkillPlan(reply, v.Text); err == nil {
			t.Fatal("unsafe edit")
		}
	}
	plan, err := parseSkillPlan(`{"description":"Summarize recipes."}`, v.Text)
	if err != nil {
		t.Fatal(err)
	}
	proposal, _ := d.editor.stage(key, v.Stamp, plan)
	if err := os.WriteFile(v.Path, []byte("edited outside"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := d.ApplySkill(proposal.Token); err != errChanged {
		t.Fatal("stale proposal applied")
	}
	if now, _ := os.ReadFile(v.Path); string(now) != "edited outside" {
		t.Fatal("external changes lost")
	}
}

func TestSkillDiscardAndBackupFailure(t *testing.T) {
	d, key, v := skillFixture(t)
	plan, err := parseSkillPlan(`{"changes":[{"before":"Next, write","after":"Write","why":"shorter"}]}`, v.Text)
	if err != nil {
		t.Fatal(err)
	}
	stage := func() SkillPlan {
		p, err := d.editor.stage(key, v.Stamp, plan)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	discarded := stage()
	d.DiscardSkillPlan()
	if _, err := d.ApplySkill(discarded.Token); err != errChanged {
		t.Fatal("discarded proposal still available")
	}
	dir, err := revisionDir(v.Path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(dir), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dir, []byte("blocks backup directory"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := d.ApplySkill(stage().Token); err != errBackup {
		t.Fatal("expected backup failure", err)
	}
	if now, err := os.ReadFile(v.Path); err != nil || string(now) != exampleSkill {
		t.Fatal("original changed without backup")
	}
}

func TestSkillCatalogRestrictions(t *testing.T) {
	d, key, v := skillFixture(t)
	catalog := []SkillSize{{Path: v.Path}, {Path: v.Path, direct: true, Bytes: (192 << 10) + 1}}
	d.editor.index(catalog)
	if catalog[0].EditID != "" || catalog[1].EditID != "" {
		t.Fatal("ineligible files offered for editing")
	}
	if _, err := d.PreviewSkill(key); err != errUnlisted {
		t.Fatal("stale key accepted")
	}
}

func TestOfficialSkillEditableWithBackup(t *testing.T) {
	base := t.TempDir()
	for _, k := range []string{"AppData", "HOME", "XDG_CONFIG_HOME"} {
		t.Setenv(k, base)
	}
	path := filepath.Join(base, ".codex", "skills", ".system", "imagegen", "SKILL.md")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(exampleSkill), 0600); err != nil {
		t.Fatal(err)
	}
	d := &Desktop{ctx: context.Background()}
	catalog := []SkillSize{{Path: path, Official: true}}
	d.editor.index(catalog)
	if catalog[0].EditID == "" || !catalog[0].Official {
		t.Fatal("official manifest was not offered for editing")
	}
	v, err := d.PreviewSkill(catalog[0].EditID)
	if err != nil || !v.Official {
		t.Fatal("official preview failed", err, v.Official)
	}
	plan, err := parseSkillPlan(`{"summary":"Shorten","changes":[{"before":"Next, write","after":"Write"}]}`, v.Text)
	if err != nil {
		t.Fatal(err)
	}
	proposal, err := d.editor.stage(catalog[0].EditID, v.Stamp, plan)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.ApplySkill(proposal.Token); err != nil {
		t.Fatal(err)
	}
	if now, _ := os.ReadFile(path); string(now) != plan.Result {
		t.Fatal("official file was not updated")
	}
	after, err := d.PreviewSkill(catalog[0].EditID)
	if err != nil || after.Backup == "" || after.Last == nil || !after.Last.Current {
		t.Fatal("official backup missing", err)
	}
	revert, err := d.PrepareRestore(catalog[0].EditID, after.Stamp)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.ApplySkill(revert.Token); err != nil {
		t.Fatal(err)
	}
	if now, _ := os.ReadFile(path); string(now) != exampleSkill {
		t.Fatal("official file was not restored")
	}

	large := []SkillSize{{Path: path, Official: true, Bytes: (192 << 10) + 1}}
	d.editor.index(large)
	if large[0].EditID != "" {
		t.Fatal("oversized official manifest offered for editing")
	}
}

func TestSkillBackupLocation(t *testing.T) {
	d, key, v := skillFixture(t)
	if v.Backup != "" || v.Backups != 0 {
		t.Fatal("reported a backup before any edit")
	}
	if err := d.OpenBackupFolder("not-a-catalog-key"); err != errUnlisted {
		t.Fatal("unknown key accepted", err)
	}
	if err := d.OpenBackupFolder(key); err != errBackup {
		t.Fatal("missing backup opened", err)
	}
	apply := func(stamp, text, before, after string) SkillPreview {
		t.Helper()
		plan, err := parseSkillPlan(`{"changes":[{"before":"`+before+`","after":"`+after+`"}]}`, text)
		if err != nil {
			t.Fatal("plan", err)
		}
		draft, err := d.editor.stage(key, stamp, plan)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := d.ApplySkill(draft.Token); err != nil {
			t.Fatal(err)
		}
		next, err := d.PreviewSkill(key)
		if err != nil {
			t.Fatal(err)
		}
		return next
	}
	root, err := backupRoot()
	if err != nil {
		t.Fatal(err)
	}
	first := apply(v.Stamp, v.Text, "Next, write", "Write")
	if first.Backup == "" || first.Backups != 1 || !filepath.IsAbs(first.Backup) || !strings.HasPrefix(first.Backup, root+string(filepath.Separator)) || filepath.Ext(first.Backup) != ".json" {
		t.Fatal("wrong backup location", first.Backup, first.Backups)
	}
	info, err := os.Stat(first.Backup)
	if err != nil || !info.Mode().IsRegular() {
		t.Fatal("backup file missing", err)
	}
	var saved savedSkill
	if b, err := os.ReadFile(first.Backup); err != nil || json.Unmarshal(b, &saved) != nil || string(saved.Original) != exampleSkill || saved.At != first.Last.At {
		t.Fatal("backup content does not match the latest revision")
	}
	second := apply(first.Stamp, first.Text, "First, list ingredients", "First list ingredients")
	if second.Backup == "" || second.Backup == first.Backup || second.Backups != 2 {
		t.Fatal("second edit did not report the newest backup", second.Backup, second.Backups)
	}
	if b, err := os.ReadFile(second.Backup); err != nil || json.Unmarshal(b, &saved) != nil || string(saved.Original) != first.Text {
		t.Fatal("newest backup should hold the previously applied text")
	}
	if _, err := os.Stat(first.Backup); err != nil {
		t.Fatal("older backup should be kept")
	}
}

func TestLiveExampleSkill(t *testing.T) {
	name := os.Getenv("TRACEFOLD_TEST_AGENT")
	if name == "" {
		t.Skip("opt-in live CLI check using a synthetic skill only")
	}
	d, key, v := makeExample(t, t.TempDir())
	proposal, err := d.PlanSkill(key, v.Stamp, name, `{"Loads":4,"Repeats":2}`, false, "")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(proposal.Result, "allergy") || len(proposal.Changes) == 0 {
		t.Fatal("missing safety instruction or edits")
	}
	if now, _ := os.ReadFile(v.Path); string(now) != exampleSkill {
		t.Fatal("agent wrote file")
	}
	t.Log(name, len(proposal.Changes), v.Tokens, proposal.Tokens)
}
