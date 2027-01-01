package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Analysis is an explicit, independent snapshot. Do not reuse the overview's
// UTC day buckets, cumulative counters or checkpoint generation usage.
type Analysis struct {
	History                                                                          []SkillHistory
	Sessions                                                                         []AnalysisSession
	Catalog                                                                          []SkillSize
	Files, Failed, Invalid, Duplicates, MissingMap, MissingTranscript, CatalogErrors int
}
type AnalysisSession struct {
	Agent, ID, Project string
	Steps              []AnalysisStep
}
type AnalysisStep struct {
	At                   int64
	Model                string
	Input, Output, Cache int64
	Reason               *int64
	Reads                int
	Skills               []string
	Compact              bool
}
type activity struct {
	reads  int
	skills []string
}

func (s *AnalysisSession) compact() {
	if n := len(s.Steps); n > 0 {
		s.Steps[n-1].Compact = true
	}
}

func (a *Analysis) step(s *AnalysisSession, x AnalysisStep, stamp string, calls activity) {
	t, err := time.Parse(time.RFC3339Nano, stamp)
	if err != nil || x.Input < 0 || x.Output < 0 || x.Cache < 0 || x.Input > 1e12 || x.Cache > 1e12 || x.Output > 1e12 || (x.Reason != nil && (*x.Reason < 0 || *x.Reason > x.Output)) {
		a.Invalid++
		return
	}
	x.At = t.UnixMilli()
	x.Reads = calls.reads
	x.Skills = calls.skills
	s.Steps = append(s.Steps, x)
}

func (a *Analysis) scan(root *os.Root, file string, visit func([]byte)) {
	f, err := root.Open(file)
	if err != nil {
		a.Failed++
		return
	}
	defer f.Close()
	a.Files++
	r := bufio.NewReaderSize(f, 128*1024)
	var buf []byte
	skip := false
	for {
		b, err := r.ReadSlice('\n')
		if !skip && len(buf)+len(b) > 16<<20 {
			skip = true
			a.Invalid++
		}
		if !skip {
			buf = append(buf, b...)
		}
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil && err != io.EOF {
			a.Failed++
			break
		}
		if !skip && len(buf) > 0 {
			visit(bytes.TrimPrefix(buf, []byte{0xef, 0xbb, 0xbf}))
		}
		if err == io.EOF {
			break
		}
		buf = buf[:0]
		skip = false
	}
}

type codexEvent struct {
	Type, Timestamp string
	Payload         struct {
		Type, Cwd, ID, Model, Name, Input string
		Response                          string `json:"response_id"`
		Thread                            string `json:"thread_id"`
		Session                           string `json:"session_id"`
		Arguments                         json.RawMessage
		Usage                             *struct {
			Input  int64  `json:"input_tokens"`
			Cache  int64  `json:"cached_input_tokens"`
			Output int64  `json:"output_tokens"`
			Reason *int64 `json:"reasoning_output_tokens"`
		}
	}
}

func (a *Analysis) codex(root *os.Root, file string, seen map[string]bool) {
	s := AnalysisSession{Agent: "Codex", ID: strings.TrimSuffix(filepath.Base(file), ".jsonl")}
	var pending activity
	a.scan(root, file, func(line []byte) {
		// Avoid decoding prompt and tool result lines.
		head := line[:min(len(line), 512)]
		if !bytes.Contains(head, []byte("session_meta")) && !bytes.Contains(head, []byte("token_usage_record")) && !bytes.Contains(head, []byte("function_call\"")) && !bytes.Contains(head, []byte("custom_tool_call\"")) && !bytes.Contains(head, []byte("compact")) {
			return
		}
		var r codexEvent
		if json.Unmarshal(line, &r) != nil {
			a.Invalid++
			return
		}
		p := r.Payload
		switch r.Type {
		case "session_meta":
			s.Project = p.Cwd
			if p.ID != "" {
				s.ID = p.ID
			}
			return
		case "compacted":
			s.compact()
			pending = activity{}
			return
		case "response_item":
			switch p.Type {
			case "compaction":
				s.compact()
				pending = activity{}
			case "function_call", "custom_tool_call":
				pending.tool(p.Name, p.Input, p.Arguments)
			}
			return
		}
		if r.Type != "token_usage_record" && !(r.Type == "event_msg" && p.Type == "token_usage_record") {
			return
		}
		calls := pending
		pending = activity{}
		u := p.Usage
		if u == nil {
			a.Invalid++
			return
		}
		if p.Response != "" {
			thread := p.Thread
			if thread == "" {
				thread = s.ID
			}
			k := thread + "\x00" + p.Response
			if seen[k] {
				a.Duplicates++
				return
			}
			seen[k] = true
		}
		a.step(&s, AnalysisStep{Model: p.Model, Input: u.Input - u.Cache, Cache: u.Cache, Output: u.Output, Reason: u.Reason}, r.Timestamp, calls)
	})
	if len(s.Steps) > 0 {
		a.Sessions = append(a.Sessions, s)
	}
}

func workspaces(path string) (map[string]string, error) {
	db, err := openSnapshot(path)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	rows, err := db.Query("SELECT conversation_id, coalesce(workspace_uris,''), coalesce(project_id,'') FROM conversation_summaries")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, raw, pid string
		if err := rows.Scan(&id, &raw, &pid); err != nil {
			return nil, err
		}
		var paths []string
		if json.Unmarshal([]byte(raw), &paths) == nil && len(paths) == 1 && paths[0] != "" {
			out[id] = paths[0]
		} else if pid != "" {
			out[id] = "project:" + pid
		}
	}
	return out, rows.Err()
}

type plannerEvent struct {
	Type, Model string
	Time        string `json:"created_at"`
	Index       *int   `json:"step_index"`
	Input       int64  `json:"input_tokens"`
	Cache       int64  `json:"cache_read_tokens"`
	Output      int64  `json:"output_tokens"`
	Reason      *int64 `json:"reasoning_output_tokens"`
	Tools       []struct {
		Name            string
		Args, Arguments json.RawMessage
	} `json:"tool_calls"`
}

func (a *Analysis) transcript(root *os.Root, file, agent, id, project string) {
	s := AnalysisSession{ID: id, Agent: agent, Project: project}
	seen := map[string]bool{}
	a.scan(root, file, func(line []byte) {
		if !bytes.Contains(line, []byte("PLANNER_RESPONSE")) && !bytes.Contains(line, []byte("CHECKPOINT")) {
			return
		}
		var r plannerEvent
		if json.Unmarshal(line, &r) != nil {
			a.Invalid++
			return
		}
		if r.Type == "CHECKPOINT" {
			s.compact()
			return
		}
		if r.Type != "PLANNER_RESPONSE" {
			return
		}
		if r.Index != nil {
			key := fmt.Sprint(*r.Index, "/", r.Time)
			if seen[key] {
				a.Duplicates++
				return
			}
			seen[key] = true
		}
		var calls activity
		for _, t := range r.Tools {
			args := t.Args
			if len(args) == 0 {
				args = t.Arguments
			}
			if t.Name == "read_file" || t.Name == "view_file" {
				calls.tool(t.Name, "", args)
			}
		}
		a.step(&s, AnalysisStep{Model: r.Model, Input: r.Input, Cache: r.Cache, Output: r.Output, Reason: r.Reason}, r.Time, calls)
	})
	if len(s.Steps) > 0 {
		a.Sessions = append(a.Sessions, s)
	}
}

func (a *Analysis) antigravity(dir, agent string) {
	base := filepath.Dir(dir)
	projects, err := workspaces(filepath.Join(base, "conversation_summaries.db"))
	if err != nil {
		a.MissingMap++
	}
	brain := filepath.Join(base, "brain")
	root, err := os.OpenRoot(brain)
	if err != nil {
		a.Failed++
		return
	}
	defer root.Close()
	folders, err := os.ReadDir(brain)
	if err != nil {
		a.Failed++
		return
	}
	found := map[string]bool{}
	for _, e := range folders {
		if !e.IsDir() || e.Type()&os.ModeSymlink != 0 {
			continue
		}
		id := e.Name()
		file := filepath.Join(id, ".system_generated", "logs", "transcript.jsonl")
		if _, err := root.Stat(file); os.IsNotExist(err) {
			continue
		}
		found[id] = true
		a.transcript(root, file, agent, id, projects[id])
	}
	files, _ := os.ReadDir(dir)
	for _, e := range files {
		if strings.HasSuffix(e.Name(), ".db") && !found[strings.TrimSuffix(e.Name(), ".db")] {
			a.MissingTranscript++
		}
	}
}

func (d *Desktop) Analyze(keys []string) Analysis {
	d.mu.Lock()
	installed := make(map[string]string)
	for _, k := range []string{"codex", "antigravity", "agy"} {
		if root := d.roots[k]; root != "" {
			installed[k] = filepath.Dir(root)
		}
	}
	roots := map[string]string{}
	for _, k := range keys {
		switch k {
		case "codex", "archive", "antigravity", "agy":
			if p := d.roots[k]; p != "" {
				roots[k] = p
			}
		}
	}
	d.mu.Unlock()
	var a Analysis
	seen := map[string]bool{}
	for _, k := range []string{"codex", "archive", "antigravity", "agy"} {
		path := roots[k]
		if path == "" {
			continue
		}
		if k == "antigravity" || k == "agy" {
			name := "Antigravity"
			if k == "agy" {
				name += " CLI"
			}
			a.antigravity(path, name)
			continue
		}
		root, err := os.OpenRoot(path)
		if err != nil {
			a.Failed++
			continue
		}
		filepath.WalkDir(path, func(p string, e os.DirEntry, err error) error {
			if err != nil {
				a.Failed++
				return nil
			}
			if e.Type().IsRegular() && matches(k, p) {
				rel, err := filepath.Rel(path, p)
				if err == nil && filepath.IsLocal(rel) {
					a.codex(root, rel, seen)
				}
			}
			return nil
		})
		root.Close()
	}
	a.inventory(roots)
	if len(roots) > 0 {
		a.History = d.editor.history(a.Catalog, installed)
	} else {
		d.editor.index(nil)
	}
	for i := range a.Sessions {
		s := &a.Sessions[i]
		s.ID = fmt.Sprintf("%x", sha256.Sum256([]byte(s.Agent+"\x00"+s.ID)))[:12]
	}
	return a
}
