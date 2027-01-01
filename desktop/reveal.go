package main

import (
	"os/exec"
	"path/filepath"
	"runtime"
)

// revealFile opens the system file manager with the backup file selected.
// Callers must pass a path built from the app's catalog and backup directory.
func revealFile(file string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("explorer.exe", "/select,"+file).Start()
	case "darwin":
		return exec.Command("open", "-R", file).Start()
	default:
		return exec.Command("xdg-open", filepath.Dir(file)).Start()
	}
}
