package main

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// OnboardingState records whether the first-run guide was finished or skipped.
type OnboardingState struct {
	Done bool
}

func onboardingFile() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "Tracefold", "onboarding.json"), nil
}

// Onboarding reports whether the welcome guide should stay hidden.
func (d *Desktop) Onboarding() OnboardingState {
	file, err := onboardingFile()
	if err != nil {
		return OnboardingState{}
	}
	b, err := os.ReadFile(file)
	if err != nil || len(b) > 4096 {
		return OnboardingState{}
	}
	var s OnboardingState
	if json.Unmarshal(b, &s) != nil {
		return OnboardingState{}
	}
	return s
}

// CompleteOnboarding remembers that the guide was finished or skipped.
// It writes only a boolean flag under the app's own config folder.
func (d *Desktop) CompleteOnboarding() error {
	file, err := onboardingFile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		return err
	}
	b, err := json.Marshal(OnboardingState{Done: true})
	if err != nil {
		return err
	}
	return os.WriteFile(file, b, 0600)
}
