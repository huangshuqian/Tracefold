package main

import (
	"os/exec"
	"syscall"
)

func init() {
	configureCLI = func(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
}
