package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"

	"google.golang.org/protobuf/encoding/protowire"
	_ "modernc.org/sqlite"
)

var errFormat = errors.New("invalid Antigravity metadata")

// Read only the requested wire fields, leaving all other payloads opaque.
type wireField struct {
	n uint64
	b []byte
}

func projectFields(data []byte, keys ...protowire.Number) ([]wireField, error) {
	out := make([]wireField, len(keys))
	for len(data) > 0 {
		num, kind, n := protowire.ConsumeTag(data)
		if n < 0 {
			return nil, errFormat
		}
		data = data[n:]
		size := protowire.ConsumeFieldValue(num, kind, data)
		if size < 0 {
			return nil, errFormat
		}
		for i, key := range keys {
			if num != key {
				continue
			}
			switch kind {
			case protowire.VarintType:
				out[i].n, _ = protowire.ConsumeVarint(data)
			case protowire.BytesType:
				out[i].b, _ = protowire.ConsumeBytes(data)
			default:
				return nil, errFormat
			}
			break
		}
		data = data[size:]
	}
	return out, nil
}

type agyRow struct {
	ID         string    `json:"id"`
	Timestamp  uint64    `json:"timestamp"`
	Model      string    `json:"model"`
	Tokens     [4]uint64 `json:"a"`
	Checkpoint bool      `json:"checkpoint,omitempty"`
}

// ModelUsageStats stores ordinary input, output (including thinking), cache
// writes and cache reads separately. Response IDs can recur in copied sessions.
func modelStats(data []byte) (agyRow, uint64, error) {
	f, err := projectFields(data, 1, 2, 3, 4, 5, 11, 7, 12)
	if err != nil {
		return agyRow{}, 0, err
	}
	row := agyRow{Tokens: [4]uint64{f[1].n, f[2].n, f[3].n, f[4].n}}
	for _, id := range f[5:] {
		if len(id.b) > 0 {
			digest := sha256.Sum256(id.b)
			row.ID = hex.EncodeToString(digest[:])
			break
		}
	}
	return row, f[0].n, nil
}

// Generation metadata provides display labels only. Counting these rows again
// would duplicate regular calls and omit checkpoint generation.
func modelNames(tx *sql.Tx) (map[string]string, map[uint64]string, error) {
	rows, err := tx.Query("SELECT data FROM gen_metadata WHERE data IS NOT NULL")
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	names, byEnum := map[string]string{}, map[uint64]string{}
	for rows.Next() {
		var data sql.RawBytes
		if err := rows.Scan(&data); err != nil {
			return nil, nil, err
		}
		outer, err := projectFields(data, 1)
		if err != nil {
			return nil, nil, err
		}
		g, err := projectFields(outer[0].b, 4, 21, 19)
		if err != nil {
			return nil, nil, err
		}
		row, model, err := modelStats(g[0].b)
		if err != nil {
			return nil, nil, err
		}
		if row.ID == "" {
			continue
		}
		for _, label := range g[1:] {
			if len(label.b) == 0 || len(label.b) > 256 || !utf8.Valid(label.b) {
				continue
			}
			name := string(label.b)
			names[row.ID] = name
			if old, ok := byEnum[model]; ok && old != name {
				byEnum[model] = ""
			} else {
				byEnum[model] = name
			}
			break
		}
	}
	return names, byEnum, rows.Err()
}

func openSnapshot(path string) (*sql.DB, error) {
	// Closed WAL databases may have no sidecars. Avoid creating them. With
	// an active WAL, read a SQLite snapshot including its committed frames.
	files := map[string]bool{}
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		info, err := os.Lstat(path + suffix)
		if suffix != "" && os.IsNotExist(err) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() {
			return nil, errFormat
		}
		files[suffix] = true
	}
	if files["-journal"] || files["-wal"] && !files["-shm"] {
		return nil, errFormat
	}
	uri := url.URL{Scheme: "file", Path: "/" + strings.TrimPrefix(filepath.ToSlash(path), "/"), RawQuery: "mode=ro"}
	if !files["-wal"] {
		uri.RawQuery += "&immutable=1"
	}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	return db, nil
}

func antigravityUsage(path string) (string, error) {
	db, err := openSnapshot(path)
	if err != nil {
		return "", err
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	names, byEnum, err := modelNames(tx)
	if err != nil {
		return "", err
	}
	rows, err := tx.Query("SELECT step_type, metadata FROM steps WHERE metadata IS NOT NULL")
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var out strings.Builder
	encoder := json.NewEncoder(&out)
	for rows.Next() {
		var kind int
		var data sql.RawBytes
		if err := rows.Scan(&kind, &data); err != nil {
			return "", err
		}
		step, err := projectFields(data, 1, 9)
		if err != nil {
			return "", err
		}
		if len(step[1].b) == 0 {
			continue
		}
		row, model, err := modelStats(step[1].b)
		if err != nil {
			return "", err
		}
		if row.Tokens == [4]uint64{} {
			continue
		}
		ts, err := projectFields(step[0].b, 1, 2)
		if err != nil || ts[0].n == 0 || ts[0].n > 253402300799 || ts[1].n >= 1e9 {
			return "", errFormat
		}
		row.Timestamp = ts[0].n*1000 + ts[1].n/1e6
		row.Checkpoint = kind == 23
		row.Model = names[row.ID]
		if row.Model == "" {
			row.Model = byEnum[model]
		}
		if row.Model == "" {
			row.Model = "Antigravity #" + strconv.FormatUint(model, 10)
		}
		if err := encoder.Encode(row); err != nil {
			return "", err
		}
	}
	return out.String(), rows.Err()
}
