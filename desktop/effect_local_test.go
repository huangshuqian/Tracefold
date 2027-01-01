package main

import (
	"encoding/json"
	"os"
	"testing"
)

// Opt-in: export the same anonymous analysis snapshot the desktop UI receives
// so an independent script can re-check effect numbers against raw logs.
// It only reads local logs and never includes prompts or tool output.
func TestLocalEffectSnapshot(t *testing.T) {
	out := os.Getenv("TRACEFOLD_LOCAL_SNAPSHOT")
	if out == "" {
		t.Skip("set TRACEFOLD_LOCAL_SNAPSHOT to export a local analysis snapshot")
	}
	d := newDesktop()
	a := d.Analyze([]string{"codex"})
	b, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(out, b, 0600); err != nil {
		t.Fatal(err)
	}
	t.Logf("wrote %d bytes, sessions=%d catalog=%d history=%d", len(b), len(a.Sessions), len(a.Catalog), len(a.History))
}

// Opt-in: export the real SkillPreview metadata (no file text) for the
// catalogued skills that have backups, so the UI can be checked against the
// same values the desktop app uses. Paths and token counts stay local.
func TestLocalSkillPreview(t *testing.T) {
	out := os.Getenv("TRACEFOLD_LOCAL_PREVIEW")
	if out == "" {
		t.Skip("set TRACEFOLD_LOCAL_PREVIEW to export local skill preview metadata")
	}
	d := newDesktop()
	a := d.Analyze([]string{"codex"})
	var previews []SkillPreview
	for _, c := range a.Catalog {
		if c.State != "optimized" || c.EditID == "" {
			continue
		}
		v, err := d.PreviewSkill(c.EditID)
		if err != nil {
			t.Fatal(err)
		}
		v.Text = ""
		previews = append(previews, v)
	}
	b, err := json.MarshalIndent(previews, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(out, b, 0600); err != nil {
		t.Fatal(err)
	}
	t.Logf("wrote %d previews", len(previews))
}
