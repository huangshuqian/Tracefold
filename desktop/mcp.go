package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// The MCP process has no log reader. Its only input is an explicitly prepared
// snapshot. Decode into a fixed schema on both sides of the file boundary.
type usageSummary struct {
	Steps, Sessions, Input, Output, Cache, Compactions, Reads, Loads, Repeats int64
}
type skillEvidence struct {
	ID                                                           string
	Loads, Sessions, Repeats, Samples, Shared, Short, AfterSteps int64
	MeanDelta, MeanAfter, DescriptionChars, BodyEstimate         *int64
}
type projectEvidence struct {
	ID string
	usageSummary
}
type diagnosisData struct {
	From, To                                   string
	Totals                                     usageSummary
	Projects                                   []projectEvidence
	Skills                                     []skillEvidence
	Unassigned, MissingTranscripts, ReadErrors int64
}
type storedDiagnosis struct {
	Expires int64
	Data    diagnosisData
}

var runKey = regexp.MustCompile("^[0-9a-f]{32}$")
var unavailable = errors.New("no active Tracefold snapshot")

func (d diagnosisData) valid() bool {
	start, e1 := time.Parse("2006-01-02", d.From)
	end, e2 := time.Parse("2006-01-02", d.To)
	if e1 != nil || e2 != nil || end.Before(start) || d.Totals.Steps <= 0 || len(d.Skills) > 5000 || len(d.Projects) > 5000 {
		return false
	}
	for i, s := range d.Skills {
		if s.ID != fmt.Sprintf("S%02d", i+1) {
			return false
		}
	}
	for i, p := range d.Projects {
		if p.ID != fmt.Sprintf("P%02d", i+1) {
			return false
		}
	}
	return true
}

func parseDiagnosis(raw string) (diagnosisData, error) {
	var d diagnosisData
	if len(raw) > 2<<20 || json.Unmarshal([]byte(raw), &d) != nil || !d.valid() {
		return diagnosisData{}, unavailable
	}
	return d, nil
}
func diagnosisFile(key string) (string, error) {
	if key != "shared" && !runKey.MatchString(key) {
		return "", unavailable
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", unavailable
	}
	return filepath.Join(base, "Tracefold", "diagnostics", key+".json"), nil
}
func storeDiagnosis(key string, d diagnosisData, ttl time.Duration) error {
	path, err := diagnosisFile(key)
	if err != nil || !d.valid() {
		return unavailable
	}
	if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), "snapshot-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(storedDiagnosis{time.Now().Add(ttl).Unix(), d})
	if closeErr := f.Close(); err != nil || closeErr != nil {
		return unavailable
	}
	return os.Rename(f.Name(), path)
}
func readDiagnosis(key string) (storedDiagnosis, error) {
	path, err := diagnosisFile(key)
	if err != nil {
		return storedDiagnosis{}, unavailable
	}
	f, err := os.Open(path)
	if err != nil {
		return storedDiagnosis{}, unavailable
	}
	defer f.Close()
	var snap storedDiagnosis
	if json.NewDecoder(io.LimitReader(f, 4<<20)).Decode(&snap) != nil || !snap.Data.valid() || snap.Expires <= time.Now().Unix() {
		return storedDiagnosis{}, unavailable
	}
	return snap, nil
}
func (d *Desktop) ShareDiagnosis(raw string) error {
	if raw == "" {
		path, err := diagnosisFile("shared")
		if err != nil {
			return unavailable
		}
		if err = os.Remove(path); err != nil && !os.IsNotExist(err) {
			return unavailable
		}
		return nil
	}
	data, err := parseDiagnosis(raw)
	if err != nil || storeDiagnosis("shared", data, time.Hour) != nil {
		return unavailable
	}
	return nil
}

const diagnosisNotes = "Input excludes cache. Output includes reasoning. Reads and loads are inferred attempts. Repeats are within one session. MeanDelta is signed next-step uncached input minus current input, excluding compaction and missing next steps. Shared loads can share one delta. MeanAfter is uncached input plus output per step until compaction, session or window end. Short counts loads followed by at most 3 steps before compaction or log end. BodyEstimate reflects today's manifest. Estimates are not bills or proof of causation. IDs apply only within this snapshot."

func mcpTools() []object {
	tools := []object{}
	for _, def := range [][2]string{
		{"tracefold_diagnose", "Read the approved redacted local analysis snapshot, top projects and priority skill evidence. Start here."},
		{"tracefold_skills", "Page through anonymous skill evidence in the approved snapshot, 20 per page."},
		{"tracefold_projects", "Page through anonymous project usage in the approved snapshot, 20 per page."},
	} {
		fields := object{}
		if def[0] != "tracefold_diagnose" {
			fields["page"] = object{"type": "integer", "minimum": 1, "maximum": 250, "default": 1}
		}
		tools = append(tools, object{"name": def[0], "description": def[1], "inputSchema": object{"type": "object", "properties": fields, "additionalProperties": false}, "annotations": object{"readOnlyHint": true, "destructiveHint": false, "openWorldHint": false}})
	}
	return tools
}
func pageOf[T any](items []T, page, size int) []T {
	i := min(len(items), (page-1)*size)
	return items[i:min(i+size, len(items))]
}
func callSnapshot(key, name string, args map[string]json.RawMessage) (object, error) {
	page := 1
	for arg, v := range args {
		if name == "tracefold_diagnose" || arg != "page" || json.Unmarshal(v, &page) != nil || page < 1 || page > 250 || string(v) == "null" {
			return nil, errors.New("invalid parameters")
		}
	}
	if name != "tracefold_diagnose" && name != "tracefold_skills" && name != "tracefold_projects" {
		return nil, errors.New("unknown tool")
	}
	snap, err := readDiagnosis(key)
	if err != nil {
		return object{"isError": true, "content": []object{{"type": "text", "text": "No active snapshot. Open Tracefold AI Diagnostics and share the current snapshot."}}}, nil
	}
	data := snap.Data
	result := object{"from": data.From, "to": data.To, "notes": diagnosisNotes, "skillCount": len(data.Skills), "projectCount": len(data.Projects)}
	switch name {
	case "tracefold_diagnose":
		result["totals"] = data.Totals
		result["skills"] = pageOf(data.Skills, 1, 8)
		result["projects"] = pageOf(data.Projects, 1, 4)
		result["unassignedSteps"] = data.Unassigned
		result["missingTranscripts"] = data.MissingTranscripts
		result["readErrors"] = data.ReadErrors
	case "tracefold_skills":
		result["skills"] = pageOf(data.Skills, page, 20)
	case "tracefold_projects":
		result["projects"] = pageOf(data.Projects, page, 20)
	}
	body, err := json.Marshal(result)
	if err != nil {
		return nil, err
	}
	if key != "shared" && name == "tracefold_diagnose" {
		path, _ := diagnosisFile(key)
		// Receipt contains no data. It distinguishes a tool read from a model guess.
		if err := os.WriteFile(path+".read", []byte("ok"), 0600); err != nil {
			return nil, err
		}
	}
	return object{"content": []object{{"type": "text", "text": string(body)}}}, nil
}

type mcpRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}

func rpcError(id json.RawMessage, code int, message string) object {
	return object{"jsonrpc": "2.0", "id": id, "error": object{"code": code, "message": message}}
}
func dispatchMCP(line []byte, key string) object {
	var r mcpRequest
	if !json.Valid(line) {
		return rpcError(nil, -32700, "Parse error")
	}
	if json.Unmarshal(line, &r) != nil || r.JSONRPC != "2.0" || r.Method == "" {
		return rpcError(nil, -32600, "Invalid request")
	}
	if len(r.ID) == 0 {
		return nil
	}
	var result object
	switch r.Method {
	case "initialize":
		var p struct{ ProtocolVersion string }
		if json.Unmarshal(r.Params, &p) != nil || p.ProtocolVersion == "" {
			return rpcError(r.ID, -32602, "Invalid params")
		}
		switch p.ProtocolVersion {
		case "2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25":
		default:
			p.ProtocolVersion = "2025-11-25"
		}
		result = object{"protocolVersion": p.ProtocolVersion, "serverInfo": object{"name": "tracefold", "version": desktopVersion}, "capabilities": object{"tools": object{}}}
	case "ping":
		result = object{}
	case "tools/list":
		result = object{"tools": mcpTools()}
	case "tools/call":
		var p struct {
			Name      string
			Arguments map[string]json.RawMessage
		}
		if json.Unmarshal(r.Params, &p) != nil {
			return rpcError(r.ID, -32602, "Invalid params")
		}
		var err error
		result, err = callSnapshot(key, p.Name, p.Arguments)
		if err != nil {
			return rpcError(r.ID, -32602, "Invalid tool or arguments")
		}
	default:
		return rpcError(r.ID, -32601, "Method not found")
	}
	return object{"jsonrpc": "2.0", "id": r.ID, "result": result}
}
func serveMCP(in io.Reader, out io.Writer, key string) {
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 4096), 1<<20)
	enc := json.NewEncoder(out)
	for scanner.Scan() {
		reply := dispatchMCP(scanner.Bytes(), key)
		if reply != nil && enc.Encode(reply) != nil {
			return
		}
	}
}
