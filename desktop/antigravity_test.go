package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"google.golang.org/protobuf/encoding/protowire"
)

func integer(n protowire.Number, v uint64) []byte {
	return protowire.AppendVarint(protowire.AppendTag(nil, n, protowire.VarintType), v)
}

func blob(n protowire.Number, b []byte) []byte {
	return protowire.AppendBytes(protowire.AppendTag(nil, n, protowire.BytesType), b)
}

func TestAntigravitySnapshot(t *testing.T) {
	root := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(root, "example.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(q string, args ...any) {
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("PRAGMA journal_mode=WAL")
	exec("CREATE TABLE steps(step_type INTEGER, metadata BLOB)")
	exec("CREATE TABLE gen_metadata(data BLOB)")
	stats := integer(1, 123)
	for i, v := range []uint64{10, 20, 3, 200} {
		stats = append(stats, integer(protowire.Number(2+i), v)...)
	}
	stats = append(stats, integer(9, 15)...) // already in output
	usage := append(stats, blob(11, []byte("private-id"))...)
	generation := append(blob(4, usage), blob(21, []byte("Example Model"))...)
	generation = append(generation, blob(30, []byte("private-content"))...)
	exec("INSERT INTO gen_metadata VALUES(?)", blob(1, generation))
	timestamp := blob(1, integer(1, 1797900000))
	exec("INSERT INTO steps VALUES(15,?)", append(timestamp, blob(9, usage)...))
	exec("INSERT INTO steps VALUES(1,?)", timestamp)
	d := Desktop{roots: map[string]string{"agy": root, "antigravity": root}}
	scan := func(key string) Entry {
		result, err := d.Scan([]string{key})
		if err != nil || result.Failed > 0 || len(result.Files) != 1 || result.Files[0].Path != key+"/example.db" {
			t.Fatal("unexpected database scan")
		}
		return result.Files[0]
	}
	v := scan("agy").Version
	checkpoint := append(stats, blob(11, []byte("private-checkpoint"))...)
	exec("INSERT INTO steps VALUES(23,?)", append(timestamp, blob(9, checkpoint)...))
	entry := scan("agy")
	if entry.Version == v {
		t.Fatal("WAL changes must invalidate the cache")
	}
	text, err := d.Usage(entry.Token)
	if err != nil || strings.Contains(text, "private") {
		t.Fatal("projection failed or leaked metadata", err)
	}
	lines := strings.Split(strings.TrimSpace(text), "\n")
	if len(lines) != 2 {
		t.Fatal("expected exactly one call and one checkpoint")
	}
	for i, line := range lines {
		var r agyRow
		if json.Unmarshal([]byte(line), &r) != nil || r.ID == "" || r.Timestamp != 1797900000000 || r.Model != "Example Model" || r.Checkpoint != (i == 1) || r.Tokens != [4]uint64{10, 20, 3, 200} {
			t.Fatal("wrong projection")
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	closed, err := d.Usage(scan("antigravity").Token)
	if err != nil || closed != text {
		t.Fatal("closed and live databases disagree")
	}
	entries, err := os.ReadDir(root)
	if err != nil || len(entries) != 1 {
		t.Fatal("reading a closed database created sidecars")
	}
	if _, err := projectFields([]byte{0x4a, 0x09}, 9); err == nil {
		t.Fatal("accepted truncated message")
	}
	if matches("custom", "example.db") || matches("agy", "example.db-shm") {
		t.Fatal("unexpected database source")
	}
}

func TestLimits(t *testing.T) {
	data := []byte(`{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Example","buckets":[{"window":"weekly","remaining_fraction":0,"reset_time":"2027-01-01T00:00:00Z"},{"window":"5h","remaining_fraction":1,"disabled":true}]}]}}}`)
	limits, err := parseLimits(data)
	if err != nil || len(limits) != 2 || limits[0].Disabled || limits[0].Remaining != 0 || limits[0].Reset == "" || !limits[1].Disabled {
		t.Fatal("zero quota and disabled windows differ")
	}
	if _, err := parseLimits([]byte("{}")); err == nil {
		t.Fatal("accepted unknown response")
	}
}
