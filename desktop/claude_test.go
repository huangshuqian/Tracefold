package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestClaudeDiagnosticArgsKeepPromptOffCommandLine(t *testing.T) {
	args := claudeDiagnosticArgs(`C:\Tools\Tracefold.exe`, "abc123", "")
	joined := strings.Join(args, "\n")
	for _, want := range []string{"--print", "--output-format\njson", "--strict-mcp-config", "--allowedTools\nmcp__tracefold__tracefold_diagnose", "--tools\n", "--permission-mode\ndontAsk", "--disable-slash-commands", "--no-session-persistence", "--setting-sources\n"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in %q", want, joined)
		}
	}
	index := -1
	for i, arg := range args {
		if arg == "--mcp-config" {
			index = i
			break
		}
	}
	if index < 0 || index+1 >= len(args) {
		t.Fatal("missing MCP config")
	}
	var config struct {
		MCPServers map[string]struct {
			Command string
			Args    []string
		} `json:"mcpServers"`
	}
	if err := json.Unmarshal([]byte(args[index+1]), &config); err != nil {
		t.Fatal(err)
	}
	server := config.MCPServers["tracefold"]
	if server.Command != `C:\Tools\Tracefold.exe` || len(server.Args) != 2 || server.Args[0] != "mcp" || server.Args[1] != "abc123" {
		t.Fatalf("unexpected MCP server: %+v", server)
	}
}

func TestClaudeDiagnosticArgsIncludeModel(t *testing.T) {
	args := claudeDiagnosticArgs(`C:\Tools\Tracefold.exe`, "abc123", "opus")
	joined := strings.Join(args, "\n")
	if !strings.Contains(joined, "--model\nopus") {
		t.Fatalf("missing model flag in %q", joined)
	}
	if strings.Contains(strings.Join(claudeDiagnosticArgs(`C:\Tools\Tracefold.exe`, "abc123", ""), "\n"), "--model") {
		t.Fatal("default model must not pass --model")
	}
}

func TestParseClaudeAnswer(t *testing.T) {
	answer, err := parseAgentAnswer("claude", []byte(`{"type":"result","subtype":"success","is_error":false,"result":"S01 建议"}`))
	if err != nil || answer != "S01 建议" {
		t.Fatalf("unexpected success: %q %v", answer, err)
	}
	_, err = parseAgentAnswer("claude", []byte(`{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login"}`))
	if err == nil || err.Error() != "agent_login" {
		t.Fatalf("expected login error, got %v", err)
	}
	_, err = parseAgentAnswer("claude", []byte(`{"type":"result","subtype":"error_during_execution","is_error":false,"result":""}`))
	if err == nil || err.Error() != "agent_failed" {
		t.Fatalf("expected failed error, got %v", err)
	}
	if _, err := parseAgentAnswer("claude", []byte("not json")); err == nil {
		t.Fatal("expected invalid JSON error")
	}
}

func TestAgentErrorClassification(t *testing.T) {
	cases := map[string]string{
		"Rate limit exceeded":              "agent_rate_limit",
		"Credit balance is too low":        "agent_quota",
		"401 unauthorized":                 "agent_login",
		"request timed out":                "agent_timeout",
		"mcp server unavailable":           "agent_mcp",
		"workspace is not trusted":         "agent_untrusted",
		"permission denied":                "agent_permission",
		"invalid model: gpt-nope":          "agent_model",
		"model not found":                  "agent_model",
		"something else entirely happened": "agent_failed",
	}
	for input, want := range cases {
		if got := agentError(input).Error(); got != want {
			t.Fatalf("%q: got %q, want %q", input, got, want)
		}
	}
}

func TestBundledClaudePicksNewestBuild(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("bundled Claude detection is Windows-only")
	}
	local := t.TempDir()
	makeBuild := func(version, build string, when time.Time) string {
		dir := filepath.Join(local, "Claude-3p", "claude-code", version, build)
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(dir, "claude.exe")
		if err := os.WriteFile(path, []byte("stub"), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, when, when); err != nil {
			t.Fatal(err)
		}
		return path
	}
	makeBuild("2.0.0", "older", time.Now().Add(-2*time.Hour))
	newest := makeBuild("2.1.358", "newer", time.Now().Add(-time.Hour))
	if got := bundledClaude(local); got != newest {
		t.Fatalf("got %q, want %q", got, newest)
	}
}
