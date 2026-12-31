package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"path/filepath"
	"strings"
)

// Live sources send only usage and attribution fields across the native bridge.
// Calculation, deduplication and date bucketing stay in the shared JS collector.
type object = map[string]any

func selectFields(src object, fields ...string) object {
	dst := object{}
	for _, key := range fields {
		switch v := src[key].(type) {
		case string, float64, bool:
			dst[key] = v
		}
	}
	return dst
}
func nested(v any) object { m, _ := v.(object); return m }
func tokens(v any) object {
	return selectFields(nested(v), "input_tokens", "output_tokens", "cached_input_tokens", "cache_write_input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "total_tokens")
}
func project(r object) object {
	typ, _ := r["type"].(string)
	out := selectFields(r, "type", "timestamp", "sessionId")
	cwd := func(dst, src object) {
		if path, ok := src["cwd"].(string); ok && path != "" {
			dst["cwd"] = filepath.Base(path)
		}
	}
	switch typ {
	case "session_meta", "turn_context", "event_msg", "token_usage_record", "token_count":
		p := nested(r["payload"])
		if typ == "event_msg" && p["type"] != "token_count" && p["type"] != "token_usage_record" {
			return nil
		}
		q := selectFields(p, "id", "model", "type", "session_id", "thread_id", "response_id")
		cwd(q, p)
		if typ == "session_meta" {
			subagent := nested(p["source"])["subagent"]
			spawn := nested(nested(subagent)["thread_spawn"])
			if parent, ok := spawn["parent_thread_id"].(string); ok {
				q["source"] = object{"subagent": object{"thread_spawn": object{"parent_thread_id": parent}}}
			} else if subagent != nil {
				// Only the marker is needed. Do not forward arbitrary subagent metadata.
				q["source"] = object{"subagent": true}
			}
		}
		if info := nested(p["info"]); info != nil {
			q["info"] = object{"last_token_usage": tokens(info["last_token_usage"]), "total_token_usage": tokens(info["total_token_usage"])}
		}
		if p["usage"] != nil {
			q["usage"] = tokens(p["usage"])
			q["thread_token_usage"] = tokens(p["thread_token_usage"])
		}
		out["payload"] = q
	case "assistant":
		out = selectFields(r, "type", "timestamp", "sessionId", "agentId", "isSidechain", "requestId")
		cwd(out, r)
		m := nested(r["message"])
		msg := selectFields(m, "id", "model")
		if m["usage"] != nil {
			msg["usage"] = tokens(m["usage"])
		}
		out["message"] = msg
	case "user":
		child := selectFields(nested(r["toolUseResult"]), "agentId")
		if len(child) == 0 {
			return nil
		}
		out["toolUseResult"] = child
	case "gemini":
		if r["tokens"] == nil {
			return nil
		}
		out = selectFields(r, "type", "id", "model", "timestamp", "sessionId")
		out["tokens"] = selectFields(nested(r["tokens"]), "input", "output", "cached", "thoughts", "tool", "total")
	case "":
		if update := selectFields(nested(r["$set"]), "sessionId"); len(update) > 0 {
			out["$set"] = update
		}
		if len(out) == 0 {
			return nil
		}
	default:
		return nil
	}
	return out
}

func usageOnly(input io.Reader, document bool) (string, error) {
	var result strings.Builder
	enc := json.NewEncoder(&result)
	emit := func(r object) {
		if row := project(r); row != nil {
			_ = enc.Encode(row)
		}
	}
	if document {
		var session struct {
			Session  string            `json:"sessionId"`
			Messages []json.RawMessage `json:"messages"`
		}
		if err := json.NewDecoder(input).Decode(&session); err != nil {
			return "", errors.New("invalid session JSON")
		}
		emit(object{"sessionId": session.Session})
		for _, raw := range session.Messages {
			var msg object
			if json.Unmarshal(raw, &msg) == nil && msg["type"] == "gemini" {
				emit(msg)
			}
		}
		return result.String(), nil
	}
	reader := bufio.NewReaderSize(input, 128*1024)
	var line []byte
	skip := false
	for {
		piece, err := reader.ReadSlice('\n')
		if !skip && len(line)+len(piece) > 16<<20 {
			skip = true
			result.WriteString("{\n")
		}
		if !skip {
			line = append(line, piece...)
		}
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil && err != io.EOF {
			return "", errors.New("read failed")
		}
		if !skip && len(line) > 0 {
			// Skip large tool outputs and prompt blocks before allocating JSON objects.
			if bytes.Contains(line, []byte(`"usage"`)) || bytes.Contains(line, []byte(`"token_count"`)) ||
				bytes.Contains(line, []byte(`"session_meta"`)) || bytes.Contains(line, []byte(`"turn_context"`)) ||
				bytes.Contains(line, []byte(`"sessionId"`)) || bytes.Contains(line, []byte(`"tokens"`)) {
				var r object
				if json.Unmarshal(bytes.TrimPrefix(line, []byte{0xef, 0xbb, 0xbf}), &r) != nil {
					result.WriteString("{\n")
				} else {
					emit(r)
				}
			}
		}
		if err == io.EOF {
			break
		}
		skip = false
		line = line[:0]
	}
	return result.String(), nil
}
