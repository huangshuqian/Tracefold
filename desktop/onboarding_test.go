package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestOnboardingState(t *testing.T) {
	base := t.TempDir()
	for _, k := range []string{"AppData", "HOME", "XDG_CONFIG_HOME"} {
		t.Setenv(k, base)
	}
	d := &Desktop{}
	if d.Onboarding().Done {
		t.Fatal("fresh install should show the guide")
	}
	if err := d.CompleteOnboarding(); err != nil {
		t.Fatal(err)
	}
	if !(&Desktop{}).Onboarding().Done {
		t.Fatal("completed guide should stay hidden")
	}
	file, err := onboardingFile()
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		t.Fatal("state file should be private")
	}
	if filepath.Base(file) != "onboarding.json" {
		t.Fatal("unexpected state file", file)
	}
	if err := os.WriteFile(file, []byte("not json"), 0600); err != nil {
		t.Fatal(err)
	}
	if (&Desktop{}).Onboarding().Done {
		t.Fatal("corrupt state should fall back to showing the guide")
	}
}
