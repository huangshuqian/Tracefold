package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

type DiagnosticStatus struct {
	Codex, Antigravity bool
	Executable         string
	Expires            int64
}

func findAgent(name string) string {
	if name != "codex" && name != "agy" {
		return ""
	}
	home, _ := os.UserHomeDir()
	var paths []string
	if runtime.GOOS == "windows" {
		for _, base := range []string{os.Getenv("LOCALAPPDATA"), filepath.Join(home, "AppData", "Local")} {
			if filepath.IsAbs(base) {
				paths = append(paths, filepath.Join(base, name, "bin", name+".exe"))
			}
		}
		if name == "codex" {
			// npm's Windows shim is a script. Locate its native binary instead of
			// evaluating a shell command with user-controlled arguments.
			shim, _ := exec.LookPath("codex.cmd")
			for _, base := range []string{filepath.Dir(shim), filepath.Join(home, "npm-global"), filepath.Join(home, "AppData", "Roaming", "npm")} {
				if !filepath.IsAbs(base) {
					continue
				}
				pack := filepath.Join(base, "node_modules", "@openai", "codex")
				arch, triplet := "x64", "x86_64-pc-windows-msvc"
				if runtime.GOARCH == "arm64" {
					arch, triplet = "arm64", "aarch64-pc-windows-msvc"
				}
				for _, dir := range []string{filepath.Join(pack, "node_modules", "@openai", "codex-win32-"+arch), pack} {
					for _, bin := range []string{"bin", "codex"} {
						paths = append(paths, filepath.Join(dir, "vendor", triplet, bin, "codex.exe"))
					}
				}
			}
		}
	} else {
		paths = []string{filepath.Join(home, ".local", "bin", name), filepath.Join(home, "."+name, "bin", name), "/opt/homebrew/bin/" + name, "/usr/local/bin/" + name}
	}
	if p, err := exec.LookPath(name); err == nil && (runtime.GOOS != "windows" || strings.EqualFold(filepath.Ext(p), ".exe")) {
		paths = append(paths, p)
	}
	for _, p := range paths {
		if filepath.IsAbs(p) {
			if info, err := os.Stat(p); err == nil && info.Mode().IsRegular() {
				return p
			}
		}
	}
	return ""
}

func (d *Desktop) DiagnosticStatus() DiagnosticStatus {
	exe, _ := os.Executable()
	s := DiagnosticStatus{Codex: findAgent("codex") != "", Antigravity: findAgent("agy") != "", Executable: exe}
	if current, err := readDiagnosis("shared"); err == nil {
		s.Expires = current.Expires
	}
	return s
}

const agentTask = "Call the tracefold_diagnose MCP tool on the tracefold server exactly once. Use no other tool, no files, no shell, no network search. If that tool is unavailable, output only NO_MCP. Otherwise return 2 or 3 short optimization recommendations as plain text, each on its own line. Begin each line with an exact skill or project ID like S01 or P01 from the result. Cite its actual numbers, one concrete reversible change and one validation metric. Do not estimate savings, infer intent, or treat input deltas as causal. At most 220 words total. "

func agentCommand(ctx context.Context, name, exe, key, dir string, english bool) (*exec.Cmd, error) {
	agent := findAgent(name)
	if agent == "" {
		return nil, errors.New("not_installed")
	}
	language := "用简体中文回答，每条不超过 120 字。"
	if english {
		language = "Answer in English."
	}
	prompt := agentTask + language
	var args []string
	switch name {
	case "codex":
		args = []string{"exec", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--web-search", "disabled", "--ignore-user-config", "--no-subagents", "--no-read-memories",
			"-c", "mcp_servers.tracefold.command=" + strconv.Quote(filepath.ToSlash(exe)),
			"-c", `mcp_servers.tracefold.args=["mcp","` + key + `"]`,
			"-c", "mcp_servers.tracefold.required=true", "--color", "never", prompt}
	case "agy":
		config, _ := json.Marshal(object{"mcpServers": object{"tracefold": object{"command": exe, "args": []string{"mcp", key}}}})
		sub := filepath.Join(dir, ".agents")
		if os.Mkdir(sub, 0700) != nil || os.WriteFile(filepath.Join(sub, "mcp_config.json"), config, 0600) != nil {
			return nil, unavailable
		}
		args = []string{"--no-server", "--effort", "low", "--mode", "plan", "--disable-slash-commands", "--settings", `{"permissions":{"allow":["mcp(tracefold/tracefold_diagnose)"],"deny":["command(*)","read_file(*)","write_file(*)","read_url(*)","execute_url(*)"]}}`,
			"--output-format", "json", "--print-timeout", "110s", "-p", prompt}
	}
	cmd := exec.CommandContext(ctx, agent, args...)
	cmd.Dir = dir
	cmd.WaitDelay = 3 * time.Second
	configureCLI(cmd)
	return cmd, nil
}

func (d *Desktop) CancelDiagnosis() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.diagnosisCancel != nil {
		d.diagnosisCancel()
	}
}
func (d *Desktop) Diagnose(name, raw string, english bool) (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", unavailable
	}
	return d.runDiagnosis(name, raw, english, exe)
}

func (d *Desktop) runDiagnosis(name, raw string, english bool, exe string) (string, error) {
	data, err := parseDiagnosis(raw)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(d.ctx, 2*time.Minute)
	defer cancel()
	d.mu.Lock()
	if d.diagnosisCancel != nil {
		d.mu.Unlock()
		return "", errors.New("busy")
	}
	d.diagnosisCancel = cancel
	d.mu.Unlock()
	defer func() { d.mu.Lock(); d.diagnosisCancel = nil; d.mu.Unlock() }()
	var b [16]byte
	if _, err = rand.Read(b[:]); err != nil {
		return "", unavailable
	}
	key := hex.EncodeToString(b[:])
	dir, err := os.MkdirTemp("", "tracefold-review-")
	if err != nil {
		return "", unavailable
	}
	defer os.RemoveAll(dir)
	cmd, err := agentCommand(ctx, name, exe, key, dir, english)
	if err != nil {
		return "", err
	}
	if err = storeDiagnosis(key, data, 3*time.Minute); err != nil {
		return "", unavailable
	}
	path, _ := diagnosisFile(key)
	defer os.Remove(path)
	defer os.Remove(path + ".read")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if ctx.Err() != nil {
		return "", errors.New("cancelled_or_timed_out")
	}
	if err != nil {
		return "", agentError(stderr.String() + " " + string(out))
	}
	if _, err = os.Stat(path + ".read"); err != nil {
		return "", errors.New("no_mcp")
	}
	answer := strings.TrimSpace(string(out))
	if name == "agy" {
		var result struct{ Response, Status string }
		if json.Unmarshal(out, &result) != nil || !strings.EqualFold(result.Status, "success") {
			return "", agentError(string(out))
		}
		answer = strings.TrimSpace(result.Response)
	}
	if answer == "" || strings.Contains(answer, "NO_MCP") || len(answer) > 32000 {
		return "", errors.New("no_result")
	}
	return answer, nil
}
func agentError(msg string) error {
	msg = strings.ToLower(msg)
	for _, code := range []string{"quota", "rate limit", "401", "login", "sign in", "untrusted", "mcp", "permission", "timeout"} {
		if strings.Contains(msg, code) {
			return errors.New("agent_" + code)
		}
	}
	return errors.New("agent_failed")
}
