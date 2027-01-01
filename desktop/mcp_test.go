package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

func snapshotFixture(t *testing.T) diagnosisData {
	t.Helper()
	base := t.TempDir()
	for _, k := range []string{"AppData", "HOME", "XDG_CONFIG_HOME"} {
		t.Setenv(k, base)
	}
	path, err := diagnosisFile("shared")
	if err != nil || !strings.HasPrefix(path, base) {
		t.Fatal("expected isolated config root")
	}
	d, err := parseDiagnosis(`{"From":"2026-12-01","To":"2026-12-30","Project":"private-name","Totals":{"Steps":2,"Input":12,"Cache":500,"name":"private-name"},"Skills":[{"ID":"S01","Path":"private-name","MeanDelta":-8}],"Projects":[{"ID":"P01","Input":12}]}`)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func TestMCPSnapshotLifecycle(t *testing.T) {
	data := snapshotFixture(t)
	for i := 2; i <= 21; i++ {
		data.Skills = append(data.Skills, skillEvidence{ID: fmt.Sprintf("S%02d", i)})
	}
	body, _ := json.Marshal(data)
	if bytes.Contains(body, []byte("private-name")) {
		t.Fatal("metadata leaked")
	}
	d := Desktop{}
	if err := d.ShareDiagnosis(string(body)); err != nil {
		t.Fatal(err)
	}
	if err := d.ShareDiagnosis(string(body)); err != nil {
		t.Fatal("snapshot refresh", err)
	}
	requests := `{"jsonrpc":"2.0","id":"hello","method":"initialize","params":{"protocolVersion":"2025-06-18"}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":1,"method":"tools/list"}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"tracefold_diagnose","arguments":{}}}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"tracefold_skills","arguments":{"page":2}}}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"tracefold_projects"}}
`
	var out bytes.Buffer
	serveMCP(strings.NewReader(requests), &out, "shared")
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 5 || !strings.Contains(lines[0], "2025-06-18") || !strings.Contains(lines[0], `"serverInfo":{"name":"tracefold","version":"0.5.1-preview.1"}`) || strings.Count(lines[1], "readOnlyHint") != 3 {
		t.Fatal("unexpected handshake")
	}
	if !strings.Contains(lines[2], `S08`) || strings.Contains(lines[2], "S09") || !strings.Contains(lines[2], "-8") {
		t.Fatal("incorrect top skills")
	}
	if !strings.Contains(lines[3], "S21") || strings.Contains(lines[3], "S20") || !strings.Contains(lines[4], "P01") {
		t.Fatal("incorrect paging")
	}
	if err := d.ShareDiagnosis(""); err != nil {
		t.Fatal(err)
	}
	result, err := callSnapshot("shared", "tracefold_diagnose", nil)
	if err != nil || result["isError"] != true {
		t.Fatal("revoked snapshot remained accessible")
	}
}

func TestMCPBoundary(t *testing.T) {
	data := snapshotFixture(t)
	for _, key := range []string{"../shared", "C:/private.json", "", strings.Repeat("x", 32)} {
		if _, err := diagnosisFile(key); err == nil {
			t.Fatal("unsafe file key")
		}
	}
	key := strings.Repeat("a", 32)
	if err := storeDiagnosis(key, data, -time.Minute); err != nil {
		t.Fatal(err)
	}
	if _, err := readDiagnosis(key); err == nil {
		t.Fatal("expired snapshot")
	}
	if err := storeDiagnosis(key, data, time.Minute); err != nil {
		t.Fatal(err)
	}
	path, _ := diagnosisFile(key)
	if _, err := callSnapshot(key, "tracefold_diagnose", map[string]json.RawMessage{"path": json.RawMessage(`"other"`)}); err == nil {
		t.Fatal("accepted path")
	}
	if _, err := callSnapshot(key, "tracefold_skills", map[string]json.RawMessage{"page": json.RawMessage("0")}); err == nil {
		t.Fatal("invalid page")
	}
	if _, err := callSnapshot(key, "write_file", nil); err == nil {
		t.Fatal("unknown tool")
	}
	if _, err := os.Stat(path + ".read"); !os.IsNotExist(err) {
		t.Fatal("unexpected receipt")
	}
	if _, err := callSnapshot(key, "tracefold_diagnose", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path + ".read"); err != nil {
		t.Fatal("no receipt")
	}
	data.Skills[0].ID = "private-name"
	if data.valid() {
		t.Fatal("unsafe skill name")
	}
	if findAgent("cmd") != "" {
		t.Fatal("unexpected command")
	}
}
