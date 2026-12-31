package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

type Limit struct {
	Group, Window string
	Remaining     float64
	Disabled      bool
	Reset         string
}

var errQuota = errors.New("Antigravity quota unavailable")

func parseLimits(data []byte) ([]Limit, error) {
	var result struct {
		Status  string
		Command struct {
			Name string
			Data struct {
				Groups []struct {
					Name    string
					Buckets []struct {
						Window   string
						Fraction *float64 `json:"remaining_fraction"`
						Disabled bool
						Reset    string `json:"reset_time"`
					}
				}
			}
		}
	}
	if json.Unmarshal(data, &result) != nil || result.Status != "SUCCESS" || result.Command.Name != "usage" {
		return nil, errQuota
	}
	var limits []Limit
	for _, g := range result.Command.Data.Groups {
		for _, b := range g.Buckets {
			l := Limit{Group: g.Name, Window: b.Window, Disabled: b.Disabled, Reset: b.Reset}
			if !b.Disabled {
				if b.Fraction == nil || *b.Fraction < 0 || *b.Fraction > 1 {
					return nil, errQuota
				}
				l.Remaining = *b.Fraction
			}
			limits = append(limits, l)
		}
	}
	if len(limits) == 0 {
		return nil, errQuota
	}
	return limits, nil
}

var configureCLI = func(*exec.Cmd) {}

// Explicit user action only. Never pass source paths, log data or renderer
// arguments to the installed CLI. Only quota fields return to the webview.
func (d *Desktop) AntigravityLimits() ([]Limit, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, errQuota
	}
	paths := []string{filepath.Join(home, ".local", "bin", "agy"), filepath.Join(home, ".agy", "bin", "agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy"}
	if runtime.GOOS == "windows" {
		paths = []string{filepath.Join(home, "AppData", "Local", "agy", "bin", "agy.exe")}
		if local := os.Getenv("LOCALAPPDATA"); filepath.IsAbs(local) {
			paths = append(paths, filepath.Join(local, "agy", "bin", "agy.exe"))
		}
	}
	for _, path := range paths {
		if file, err := os.Stat(path); err != nil || !file.Mode().IsRegular() {
			continue
		}
		ctx, cancel := context.WithTimeout(d.ctx, 25*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, path, "usage", "--json")
		cmd.Dir = home
		configureCLI(cmd)
		data, err := cmd.Output()
		if err != nil {
			return nil, errQuota
		}
		return parseLimits(data)
	}
	return nil, errQuota
}
