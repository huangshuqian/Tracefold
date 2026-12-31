package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestProjectSteps(t *testing.T) {
	dir := t.TempDir()
	data := `{"type":"session_meta","payload":{"id":"a","cwd":"E:\\Work\\demo"}}
{"type":"response_item","payload":{"type":"message","text":"Get-Content .agents/skills/fake/SKILL.md"}}
{"type":"response_item","payload":{"type":"custom_tool_call","name":"exec","input":"Get-Content -LiteralPath 'E:\\Work\\demo\\.agents\\skills\\lint\\SKILL.md'"}}
{"type":"token_usage_record","timestamp":"2026-12-31T15:58:52Z","payload":{"thread_id":"a","response_id":"r","model":"sample","usage":{"input_tokens":100,"cached_input_tokens":98,"output_tokens":11,"reasoning_output_tokens":9}}}
{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100}}}}
{"type":"token_usage_record","timestamp":"2026-12-31T15:58:52Z","payload":{"thread_id":"a","response_id":"r","usage":{"input_tokens":100}}}
{"type":"compacted","payload":{"message":"secret"}}
{"type":"token_usage_record","timestamp":"2026-12-31T16:01:52Z","payload":{"response_id":"s","usage":{"input_tokens":150}}}`
	if err := os.WriteFile(filepath.Join(dir, "rollout-test.jsonl"), []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	var a Analysis
	a.codex(root, "rollout-test.jsonl", map[string]bool{})
	if a.Invalid != 0 || a.Duplicates != 1 || len(a.Sessions) != 1 || len(a.Sessions[0].Steps) != 2 || a.Sessions[0].Project != `E:\Work\demo` {
		t.Fatal("session projection")
	}
	step := a.Sessions[0].Steps[0]
	if !step.Compact || step.Input != 2 || step.Output != 11 || step.Cache != 98 || step.Reason == nil || *step.Reason != 9 || len(step.Skills) != 1 || step.Skills[0] != "E:/Work/demo/.agents/skills/lint/SKILL.md" {
		t.Fatal("wrong step")
	}
	body, _ := json.Marshal(a)
	if strings.Contains(string(body), "secret") || strings.Contains(string(body), "Get-Content") {
		t.Fatal("unexpected transcript content")
	}
}

func TestPlannerOnly(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "conversation_summaries.db"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE conversation_summaries(conversation_id TEXT,workspace_uris TEXT,project_id TEXT); INSERT INTO conversation_summaries VALUES('one','["file:///e%3A/Work/demo"]','other')`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	sub := filepath.Join(dir, "brain", "one", ".system_generated", "logs")
	if err := os.MkdirAll(sub, 0700); err != nil {
		t.Fatal(err)
	}
	input := `{"type":"PLANNER_RESPONSE","created_at":"2026-12-31T23:59:59Z","step_index":1,"input_tokens":40,"cache_read_tokens":190,"output_tokens":3,"tool_calls":[{"name":"read_file","args":{"Path":"\"E:\\Work\\demo\\.agents\\skills\\review\\SKILL.md\""}}]}
{"type":"CHECKPOINT","input_tokens":500,"output_tokens":100}
{"type":"GENERIC","input_tokens":500}
{"type":"PLANNER_RESPONSE","created_at":"2027-01-01T00:00:01Z","step_index":4,"input_tokens":8,"output_tokens":1}`
	if err := os.WriteFile(filepath.Join(sub, "transcript.jsonl"), []byte(input), 0600); err != nil {
		t.Fatal(err)
	}
	var a Analysis
	a.antigravity(filepath.Join(dir, "conversations"), "Antigravity")
	if len(a.Sessions) != 1 || a.Sessions[0].Project != "file:///e%3A/Work/demo" || len(a.Sessions[0].Steps) != 2 {
		t.Fatal("planner scope")
	}
	s := a.Sessions[0].Steps[0]
	if !s.Compact || s.Input != 40 || s.Cache != 190 || s.Reason != nil || len(s.Skills) != 1 || s.Skills[0] != "E:/Work/demo/.agents/skills/review/SKILL.md" {
		t.Fatal("incorrect planner attribution")
	}
}

func TestSkillManifestAndTools(t *testing.T) {
	m := measureSkill("---\r\nname: doc\r\ndescription: >\r\n  one\r\n  two\r\n---\r\n示例abcd")
	if m.Description != 7 || m.Body != 6 || m.BodyEstimate != 3 {
		t.Fatal("size estimate")
	}
	var c activity
	c.tool("exec_command", "", json.RawMessage(`"{\"cmd\":\"$p = '$env:USERPROFILE/.agents/skills/docs/SKILL.md'; Get-Content $p\"}"`))
	c.tool("exec", "echo 'skills/example/SKILL.md'", nil)
	c.tool("exec", "Get-Content 'folder/not-skill.md'", nil)
	if len(c.skills) != 1 || !strings.HasSuffix(c.skills[0], "/.agents/skills/docs/SKILL.md") || strings.Contains(c.skills[0], "$env:") {
		t.Fatal("variable path or false positive")
	}
}

func TestExecSkipsFixtureText(t *testing.T) {
	var reads activity
	reads.tool("exec", "await eval(load('write'))(`*** Begin Patch\nGet-Content .agents/skills/fake/SKILL.md`)", nil)
	reads.tool("exec", "await tools.apply_patch('Get-Content .agents/skills/fake/SKILL.md')", nil)
	reads.tool("exec", "await tools.exec_command({cmd:'Get-Content .agents/skills/real/SKILL.md'})", nil)
	if len(reads.skills) != 1 || reads.skills[0] != ".agents/skills/real/SKILL.md" {
		t.Fatal("example code counted as a read")
	}
}
