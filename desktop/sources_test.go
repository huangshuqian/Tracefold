package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestScanAndRefresh(t *testing.T) {
	dir := t.TempDir()
	d := &Desktop{roots: map[string]string{"codex": dir}}
	path := filepath.Join(dir, "rollout-test.jsonl")
	for _, file := range []string{path, filepath.Join(dir, "auth.json"), filepath.Join(dir, "audit.jsonl"), filepath.Join(dir, "history.jsonl")} {
		if err := os.WriteFile(file, []byte("{\"type\":\"session_meta\",\"payload\":{\"id\":\"demo\"}}\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if !d.Sources()["codex"] || d.files != nil {
		t.Fatal("discovery should only check folders")
	}
	if _, err := d.Scan([]string{"../"}); err == nil {
		t.Fatal("accepted unknown root")
	}
	if _, err := d.Usage(path); err == nil {
		t.Fatal("accepted arbitrary path")
	}
	a, err := d.Scan([]string{"codex", "codex"})
	if err != nil || len(a.Files) != 1 || a.Failed != 0 || a.Files[0].Path != "codex/rollout-test.jsonl" {
		t.Fatalf("scan %v %v", a, err)
	}
	if text, err := d.Usage(a.Files[0].Token); err != nil || !strings.Contains(text, "demo") {
		t.Fatal("missing metadata")
	}
	if err := os.WriteFile(path, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	b, err := d.Scan([]string{"codex"})
	if err != nil || b.Files[0].Version == a.Files[0].Version {
		t.Fatal("missed change")
	}
	if _, err := d.Usage(a.Files[0].Token); err == nil {
		t.Fatal("stale handle accepted")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Usage(b.Files[0].Token); err == nil {
		t.Fatal("missing file accepted")
	}
}

func TestLiveProjection(t *testing.T) {
	for _, tc := range []struct{ path, want string }{
		{"demo-project/main-001.jsonl", "agent001"},
		{"multi-tool/rollout-demo.jsonl", "thread_token_usage"},
		{"multi-tool/rollout-child.jsonl", "parent_thread_id"},
		{"multi-tool/session-gemini.json", "thoughts"},
	} {
		f, err := os.Open(filepath.Join("../examples", tc.path))
		if err != nil {
			t.Fatal(err)
		}
		text, err := usageOnly(f, strings.HasSuffix(tc.path, ".json"))
		f.Close()
		if err != nil || !strings.Contains(text, tc.want) {
			t.Fatalf("missing %s", tc.want)
		}
		for _, private := range []string{"PrivatePrompt", "/tmp/", "/demo/", "PrivateHash", "content"} {
			if strings.Contains(text, private) {
				t.Fatalf("leaked %s", private)
			}
		}
	}
}

func TestUsageOnlySkipsConversations(t *testing.T) {
	input := "{\"type\":\"response_item\",\"payload\":{\"text\":\"secret\"}}\n" +
		"{\"type\":\"event_msg\",\"payload\":{\"type\":\"user_message\",\"message\":\"token_count secret\"}}\n" +
		"{\"type\":\"assistant\",\"message\":{\"id\":\"m\",\"content\":\"secret\",\"usage\":{\"input_tokens\":5,\"other\":\"secret\"}}}\n"
	text, err := usageOnly(strings.NewReader(input), false)
	if err != nil || strings.Contains(text, "secret") || !strings.Contains(text, "input_tokens") {
		t.Fatalf("projection failed")
	}
}

func TestCodexOtherSubagent(t *testing.T) {
	input := `{"type":"session_meta","payload":{"id":"child","session_id":"parent","source":{"subagent":{"other":"private"}}}}`
	text, err := usageOnly(strings.NewReader(input), false)
	if err != nil || !strings.Contains(text, `"subagent":true`) || !strings.Contains(text, `"session_id":"parent"`) || strings.Contains(text, "private") {
		t.Fatal("expected anonymous subagent marker and parent ID")
	}
}

func TestSourcesStayScoped(t *testing.T) {
	for name, want := range map[string]bool{
		"x/chats/session-1.json": true, "x/chats/session-2.jsonl": true, "x/other/session-2.json": false,
		"x/chats/auth.json": false, "x/chats/audit.jsonl": false,
	} {
		if matches("gemini", filepath.FromSlash(name)) != want {
			t.Error(name)
		}
	}
}
