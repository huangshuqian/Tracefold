package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAntigravityHubsSortAndFilter(t *testing.T) {
	dir := t.TempDir()
	write := func(name, body string, mod time.Time) {
		t.Helper()
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(p, mod, mod); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Now()
	write("hub_1.json", `{"pid":1,"httpPort":1111,"csrfToken":"old","lsVersion":"1"}`, now.Add(-2*time.Hour))
	write("hub_2.json", `{"pid":2,"httpPort":2222,"csrfToken":"new","lsVersion":"2"}`, now)
	write("hub_3.json", `{"pid":3,"httpPort":0,"csrfToken":"bad"}`, now.Add(time.Hour))
	write("hub_4.json", `not json`, now.Add(time.Hour))
	write("other.json", `{"pid":5,"httpPort":5555,"csrfToken":"x"}`, now)
	hubs := antigravityHubs(dir)
	if len(hubs) != 2 || hubs[0].CSRF != "new" || hubs[1].CSRF != "old" {
		t.Fatalf("unexpected hubs: %+v", hubs)
	}
}

func TestAntigravityEnvOverrides(t *testing.T) {
	hub := antigravityHub{HTTPPort: 59148, CSRF: "token-1", Version: "2.43.1"}
	env := antigravityEnv([]string{
		`Path=C:\Windows`,
		`ANTIGRAVITY_LS_ADDRESS=http://127.0.0.1:1`,
		`antigravity_csrf_token=old`,
		`ANTIGRAVITY_LS_VERSION=old`,
	}, hub)
	got := map[string]string{}
	for _, entry := range env {
		parts := strings.SplitN(entry, "=", 2)
		if len(parts) == 2 {
			got[strings.ToUpper(parts[0])] = parts[1]
		}
	}
	if len(env) != 4 || got["ANTIGRAVITY_LS_ADDRESS"] != "http://127.0.0.1:59148" ||
		got["ANTIGRAVITY_CSRF_TOKEN"] != "token-1" || got["ANTIGRAVITY_LS_VERSION"] != "2.43.1" {
		t.Fatalf("unexpected env: %#v", env)
	}
}

func TestAntigravityTranscriptAnswer(t *testing.T) {
	data := []byte(strings.Join([]string{
		`{"type":"USER_INPUT","status":"DONE","content":"question"}`,
		`{"type":"PLANNER_THOUGHT","status":"DONE","content":"thinking"}`,
		`{"type":"PLANNER_RESPONSE","status":"DONE","content":"first draft"}`,
		`{"type":"GENERIC","status":"DONE","content":"tool output"}`,
		`{"type":"PLANNER_RESPONSE","status":"DONE","content":"  final S01 answer  "}`,
		`{"type":"PLANNER_RESPONSE","status":"DONE","content":""}`,
		`{broken`,
	}, "\n"))
	answer, failure := antigravityTranscriptAnswer(data)
	if answer != "final S01 answer" || failure != "" {
		t.Fatalf("unexpected answer %q failure %q", answer, failure)
	}
	answer, failure = antigravityTranscriptAnswer([]byte(`{"type":"PLANNER_RESPONSE","status":"ERROR","content":"quota exceeded"}`))
	if answer != "" || failure != "quota exceeded" {
		t.Fatalf("unexpected failure %q %q", answer, failure)
	}
}

func TestAntigravityArgAndConversationResponse(t *testing.T) {
	if got := antigravityArg("  line1\r\nline2\nline3  "); got != "line1 line2 line3" {
		t.Fatalf("unexpected flattened prompt: %q", got)
	}
	id, message := parseAntigravityConversation([]byte(`{"response":{"newConversation":{"prompt":"p","conversationId":"b45b"}}}`))
	if id != "b45b" || message != "" {
		t.Fatalf("unexpected conversation: %q %q", id, message)
	}
	if id, _ := parseAntigravityConversation([]byte("nope")); id != "" {
		t.Fatalf("expected empty id for invalid JSON, got %q", id)
	}
}

func TestLegacyAgyIsNotAnAgentCommand(t *testing.T) {
	ctx := context.Background()
	if _, err := agentCommand(ctx, "agy", `C:\Tools\Tracefold.exe`, "key", t.TempDir(), false, ""); err == nil || err.Error() != "not_installed" {
		t.Fatalf("expected agy to be rejected as an agent command, got %v", err)
	}
	if _, err := agentCommand(ctx, "antigravity", `C:\Tools\Tracefold.exe`, "key", t.TempDir(), false, ""); err == nil || err.Error() != "not_installed" {
		t.Fatalf("expected antigravity to avoid the CLI command path, got %v", err)
	}
}

func TestModelOptionsAndArguments(t *testing.T) {
	m, err := normalizeModel("  pro  ")
	if err != nil || m != "pro" {
		t.Fatalf("unexpected normalized model %q %v", m, err)
	}
	for _, bad := range []string{"--flag", "two words", "line\nbreak", strings.Repeat("x", 121)} {
		if _, err := normalizeModel(bad); err == nil || err.Error() != "agent_model" {
			t.Fatalf("expected invalid model %q, got %v", bad, err)
		}
	}
	if got := strings.Join(antigravityArgs("T", "flash", "hello"), "\n"); !strings.Contains(got, "--model=flash") || !strings.HasSuffix(got, "\nhello") {
		t.Fatalf("unexpected antigravity args: %q", got)
	}
	if got := strings.Join(antigravityArgs("T", "", "hello"), "|"); strings.Contains(got, "--model") {
		t.Fatalf("default antigravity call should not pass model: %q", got)
	}
	catalog := []byte(`{"models":[{"slug":"a","display_name":"Model A","visibility":"list"},{"slug":"a","display_name":"Dup","visibility":"list"},{"slug":"hidden","display_name":"Hidden","visibility":"hide"},{"slug":"b","display_name":"","visibility":"list"}]}`)
	models := parseCodexModels(catalog)
	if len(models) != 2 || models[0].ID != "a" || models[0].Label != "Model A" || models[1].ID != "b" || models[1].Label != "b" {
		t.Fatalf("unexpected codex models: %+v", models)
	}
	claude := claudeAgentModels()
	if len(claude) != 6 || claude[0].ID != "claude-opus-5-6" || claude[1].ID != "claude-opus-5-5" || claude[2].ID != "claude-sonnet-5-6" {
		t.Fatalf("unexpected claude models: %+v", claude)
	}
	sample := []byte(`{"clientModelConfigs":[{"label":"Gemini Neon (XHigh)","modelId":"gemini-4-neon-xhigh"},{"label":"Claude Opus 5.5 (Medium)","modelId":"claude-opus-5-5-medium"}],"clientModelSorts":[{"groups":[{"modelLabels":["Claude Opus 5.5 (Medium)","Gemini Neon (XHigh)","Missing"]}]}]}`)
	got := parseAntigravityModels(sample)
	if len(got) != 2 || got[0].ID != "claude-opus-5-5-medium" || got[1].ID != "gemini-4-neon-xhigh" {
		t.Fatalf("unexpected parsed antigravity models: %+v", got)
	}
	if got := parseAntigravityModels([]byte(`{"clientModelConfigs":[]}`)); len(got) != 0 {
		t.Fatalf("expected no antigravity models, got %+v", got)
	}
}

func TestCodexDiagnosticArgsIncludeModel(t *testing.T) {
	if findAgent("codex") == "" {
		t.Skip("Codex CLI not installed")
	}
	cmd, err := agentCommand(context.Background(), "codex", `C:\Tools\Tracefold.exe`, "key", t.TempDir(), false, "gpt-6.2-sol")
	if err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(cmd.Args, "\n")
	if !strings.Contains(joined, "--model\ngpt-6.2-sol") {
		t.Fatalf("missing model flag in %v", cmd.Args)
	}
	cmd, err = agentCommand(context.Background(), "codex", `C:\Tools\Tracefold.exe`, "key", t.TempDir(), false, "")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(strings.Join(cmd.Args, "\n"), "--model") {
		t.Fatalf("default call must not pass --model: %v", cmd.Args)
	}
}

func TestCodexModelCatalogLive(t *testing.T) {
	if os.Getenv("TRACEFOLD_TEST_CODEX_MODELS") != "1" {
		t.Skip("set TRACEFOLD_TEST_CODEX_MODELS=1 to read the local Codex model catalog")
	}
	if findAgent("codex") == "" {
		t.Skip("Codex CLI not installed")
	}
	models := (&Desktop{}).AgentModels("codex")
	if len(models) == 0 {
		t.Fatal("expected non-empty local Codex model catalog")
	}
	for _, m := range models {
		if m.ID == "" || m.Label == "" {
			t.Fatalf("invalid model entry: %+v", m)
		}
	}
	t.Logf("codex models: %d", len(models))
}

func TestCodexLiveDiagnose(t *testing.T) {
	if os.Getenv("TRACEFOLD_TEST_CODEX_DIAGNOSE") != "1" {
		t.Skip("set TRACEFOLD_TEST_CODEX_DIAGNOSE=1 to run a live Codex AI advice request")
	}
	exe, err := filepath.Abs(filepath.Join("..", "dist", "Tracefold.exe"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(exe); err != nil {
		t.Skip("build dist/Tracefold.exe first")
	}
	raw := `{"From":"2026-12-01","To":"2026-12-30","Totals":{"Steps":2,"Input":12,"Cache":500},"Skills":[{"ID":"S01","MeanDelta":-8}],"Projects":[{"ID":"P01","Input":12}]}`
	d := &Desktop{ctx: context.Background()}
	answer, err := d.runDiagnosis("codex", raw, false, "", "gpt-6.2-sol", exe)
	if err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(answer) == "" {
		t.Fatal("empty Codex advice")
	}
	t.Logf("codex answer: %s", answer)
}

func TestAntigravityModelsLive(t *testing.T) {
	if os.Getenv("TRACEFOLD_TEST_ANTIGRAVITY") != "1" {
		t.Skip("set TRACEFOLD_TEST_ANTIGRAVITY=1 to read the running Antigravity model catalog")
	}
	models := (&Desktop{}).AgentModels("antigravity")
	if len(models) == 0 {
		t.Fatal("expected a non-empty Antigravity model catalog")
	}
	foundNeon, foundOpus := false, false
	for _, model := range models {
		if model.ID == "" || model.Label == "" {
			t.Fatalf("invalid model entry: %+v", model)
		}
		if model.ID == "gemini-4-neon-xhigh" {
			foundNeon = true
		}
		if model.ID == "claude-opus-5-5-medium" {
			foundOpus = true
		}
	}
	if !foundNeon || !foundOpus {
		t.Fatalf("missing expected Antigravity models: %+v", models)
	}
	t.Logf("antigravity models: %d", len(models))
}

func TestAntigravityLivePrompt(t *testing.T) {
	if os.Getenv("TRACEFOLD_TEST_ANTIGRAVITY") != "1" {
		t.Skip("set TRACEFOLD_TEST_ANTIGRAVITY=1 to use the running Antigravity app and its quota")
	}
	if antigravityLanguageServer() == "" {
		t.Skip("Antigravity language server not installed")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	answer, err := runAntigravityPrompt(ctx, "Reply with only the single lowercase word: pong", "Tracefold live test", "gemini-4-neon-xhigh")
	if err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(strings.ToLower(answer)) != "pong" {
		t.Fatalf("unexpected live answer: %q", answer)
	}
}
