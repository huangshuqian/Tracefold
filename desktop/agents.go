package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

type DiagnosticStatus struct {
	Codex, Claude, Antigravity bool
	Executable                 string
	Expires                    int64
}

func findAgent(name string) string {
	if name != "codex" && name != "claude" {
		return ""
	}
	home, _ := os.UserHomeDir()
	var paths []string
	if runtime.GOOS == "windows" {
		if name == "claude" {
			for _, base := range []string{os.Getenv("LOCALAPPDATA"), filepath.Join(home, "AppData", "Local")} {
				if filepath.IsAbs(base) {
					if p := bundledClaude(base); p != "" {
						paths = append(paths, p)
					}
				}
			}
		}
		for _, base := range []string{os.Getenv("LOCALAPPDATA"), filepath.Join(home, "AppData", "Local")} {
			if filepath.IsAbs(base) {
				paths = append(paths, filepath.Join(base, name, "bin", name+".exe"))
			}
		}
		if name == "codex" {
			// npm's Windows shim is a script. Locate its native binary instead of
			// evaluating a shell command with user-controlled arguments.
			shim, _ := exec.LookPath("codex.cmd")
			for _, base := range []string{filepath.Dir(shim), filepath.Join(home, "npm-global"), filepath.Join(home, "AppData", "Roaming", "npm")} {
				if !filepath.IsAbs(base) {
					continue
				}
				pack := filepath.Join(base, "node_modules", "@openai", "codex")
				arch, triplet := "x64", "x86_64-pc-windows-msvc"
				if runtime.GOARCH == "arm64" {
					arch, triplet = "arm64", "aarch64-pc-windows-msvc"
				}
				for _, dir := range []string{filepath.Join(pack, "node_modules", "@openai", "codex-win32-"+arch), pack} {
					for _, bin := range []string{"bin", "codex"} {
						paths = append(paths, filepath.Join(dir, "vendor", triplet, bin, "codex.exe"))
					}
				}
			}
		}
	} else {
		paths = []string{filepath.Join(home, ".local", "bin", name), filepath.Join(home, "."+name, "bin", name), "/opt/homebrew/bin/" + name, "/usr/local/bin/" + name}
	}
	if p, err := exec.LookPath(name); err == nil && (runtime.GOOS != "windows" || strings.EqualFold(filepath.Ext(p), ".exe")) {
		paths = append(paths, p)
	}
	for _, p := range paths {
		if filepath.IsAbs(p) {
			if info, err := os.Stat(p); err == nil && info.Mode().IsRegular() {
				return p
			}
		}
	}
	return ""
}

// bundledClaude finds the newest Claude Code executable shipped beside the
// Claude desktop app: <local>/Claude-3p/claude-code/<version>/<build>/claude.exe.
func bundledClaude(local string) string {
	root := filepath.Join(local, "Claude-3p", "claude-code")
	versions, err := os.ReadDir(root)
	if err != nil {
		return ""
	}
	var best string
	var bestTime time.Time
	for _, version := range versions {
		if !version.IsDir() {
			continue
		}
		builds, err := os.ReadDir(filepath.Join(root, version.Name()))
		if err != nil {
			continue
		}
		for _, build := range builds {
			if !build.IsDir() {
				continue
			}
			p := filepath.Join(root, version.Name(), build.Name(), "claude.exe")
			info, err := os.Stat(p)
			if err != nil || !info.Mode().IsRegular() {
				continue
			}
			if best == "" || info.ModTime().After(bestTime) {
				best, bestTime = p, info.ModTime()
			}
		}
	}
	return best
}

func (d *Desktop) DiagnosticStatus() DiagnosticStatus {
	exe, _ := os.Executable()
	s := DiagnosticStatus{
		Codex:       findAgent("codex") != "",
		Claude:      findAgent("claude") != "",
		Antigravity: antigravityLanguageServer() != "",
		Executable:  exe,
	}
	if current, err := readDiagnosis("shared"); err == nil {
		s.Expires = current.Expires
	}
	return s
}

const agentTask = "Call the tracefold_diagnose MCP tool on the tracefold server exactly once. Use no other tool, no files, no shell, no network search. If that tool is unavailable, output only NO_MCP. Otherwise return 2 or 3 short optimization recommendations as plain text, each on its own line. Begin each line with an exact skill or project ID like S01 or P01 from the result. Cite its actual numbers, one concrete reversible change and one validation metric. Do not estimate savings, infer intent, or treat input deltas as causal. At most 220 words total. "

func claudeDiagnosticArgs(exe, key, model string) []string {
	config, _ := json.Marshal(object{"mcpServers": object{"tracefold": object{"command": exe, "args": []string{"mcp", key}}}})
	args := []string{
		"--print",
		"--output-format", "json",
		"--strict-mcp-config",
		"--mcp-config", string(config),
		"--allowedTools", "mcp__tracefold__tracefold_diagnose",
		"--tools", "",
		"--permission-mode", "dontAsk",
		"--disable-slash-commands",
		"--no-session-persistence",
		"--setting-sources", "",
	}
	if model != "" {
		args = append(args, "--model", model)
	}
	return args
}

func agentCommand(ctx context.Context, name, exe, key, dir string, english bool, model string) (*exec.Cmd, error) {
	if name != "codex" && name != "claude" {
		return nil, errors.New("not_installed")
	}
	agent := findAgent(name)
	if agent == "" {
		return nil, errors.New("not_installed")
	}
	model, err := normalizeModel(model)
	if err != nil {
		return nil, err
	}
	language := "用简体中文回答，每条不超过 120 字。"
	if english {
		language = "Answer in English."
	}
	prompt := agentTask + language
	var args []string
	var cmd *exec.Cmd
	switch name {
	case "codex":
		args = []string{"exec", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--web-search", "disabled", "--ignore-user-config", "--no-subagents", "--no-read-memories",
			"-c", "approval_policy=never",
			"-c", "mcp_servers.tracefold.command=" + strconv.Quote(filepath.ToSlash(exe)),
			"-c", `mcp_servers.tracefold.args=["mcp","` + key + `"]`,
			"-c", "mcp_servers.tracefold.required=true", "--color", "never"}
		if model != "" {
			args = append(args, "--model", model)
		}
		args = append(args, prompt)
		cmd = exec.CommandContext(ctx, agent, args...)
	case "claude":
		args = claudeDiagnosticArgs(exe, key, model)
		cmd = exec.CommandContext(ctx, agent, args...)
		// Claude accepts the task on stdin so the prompt stays off the command line.
		cmd.Stdin = strings.NewReader(prompt)
	}
	cmd.Dir = dir
	cmd.WaitDelay = 3 * time.Second
	cmd.Env = withSystemProxy(os.Environ())
	configureCLI(cmd)
	return cmd, nil
}

func (d *Desktop) CancelDiagnosis() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.diagnosisCancel != nil {
		d.diagnosisCancel()
	}
}

func (d *Desktop) Diagnose(name, raw string, english bool, prompt string, model string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "antigravity" {
		var err error
		model, err = normalizeModel(model)
		if err != nil {
			return "", err
		}
		prompt = strings.TrimSpace(prompt)
		if len([]rune(prompt)) > 24000 {
			return "", errors.New("antigravity_too_long")
		}
		ctx, cancel := context.WithTimeout(d.ctx, 2*time.Minute)
		defer cancel()
		d.mu.Lock()
		if d.diagnosisCancel != nil {
			d.mu.Unlock()
			return "", errors.New("busy")
		}
		d.diagnosisCancel = cancel
		d.mu.Unlock()
		defer func() { d.mu.Lock(); d.diagnosisCancel = nil; d.mu.Unlock() }()
		guard := "Do not use tools, files, commands, web search or MCP. Answer directly in plain text. "
		return runAntigravityPrompt(ctx, guard+prompt, "Tracefold AI advice", model)
	}
	exe, err := os.Executable()
	if err != nil {
		return "", unavailable
	}
	return d.runDiagnosis(name, raw, english, prompt, model, exe)
}

func (d *Desktop) runDiagnosis(name, raw string, english bool, prompt string, model string, exe string) (string, error) {
	if name != "codex" && name != "claude" {
		return "", errors.New("not_installed")
	}
	model, err := normalizeModel(model)
	if err != nil {
		return "", err
	}
	data, err := parseDiagnosis(raw)
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(d.ctx, 2*time.Minute)
	defer cancel()
	d.mu.Lock()
	if d.diagnosisCancel != nil {
		d.mu.Unlock()
		return "", errors.New("busy")
	}
	d.diagnosisCancel = cancel
	d.mu.Unlock()
	defer func() { d.mu.Lock(); d.diagnosisCancel = nil; d.mu.Unlock() }()
	var b [16]byte
	if _, err = rand.Read(b[:]); err != nil {
		return "", unavailable
	}
	key := hex.EncodeToString(b[:])
	dir, err := os.MkdirTemp("", "tracefold-review-")
	if err != nil {
		return "", unavailable
	}
	defer os.RemoveAll(dir)
	cmd, err := agentCommand(ctx, name, exe, key, dir, english, model)
	if err != nil {
		return "", err
	}
	if err = storeDiagnosis(key, data, 3*time.Minute); err != nil {
		return "", unavailable
	}
	path, _ := diagnosisFile(key)
	defer os.Remove(path)
	defer os.Remove(path + ".read")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if ctx.Err() != nil {
		return "", errors.New("cancelled_or_timed_out")
	}
	if name == "claude" {
		if len(bytes.TrimSpace(out)) > 0 {
			answer, parseErr := parseAgentAnswer("claude", out)
			if parseErr != nil {
				return "", parseErr
			}
			if err != nil {
				return "", errors.New("agent_failed")
			}
			if _, statErr := os.Stat(path + ".read"); statErr != nil {
				return "", errors.New("no_mcp")
			}
			if answer == "" || strings.Contains(answer, "NO_MCP") || len(answer) > 32000 {
				return "", errors.New("no_result")
			}
			return answer, nil
		}
		if err != nil {
			return "", agentError(stderr.String() + " " + string(out))
		}
		return "", errors.New("no_result")
	}
	if err != nil {
		return "", agentError(stderr.String() + " " + string(out))
	}
	if _, err = os.Stat(path + ".read"); err != nil {
		return "", errors.New("no_mcp")
	}
	answer := strings.TrimSpace(string(out))
	if answer == "" || strings.Contains(answer, "NO_MCP") || len(answer) > 32000 {
		return "", errors.New("no_result")
	}
	return answer, nil
}

func parseAgentAnswer(name string, out []byte) (string, error) {
	if name != "claude" {
		return "", errors.New("agent_failed")
	}
	var result struct {
		Type    string `json:"type"`
		Subtype string `json:"subtype"`
		IsError bool   `json:"is_error"`
		Result  string `json:"result"`
	}
	if json.Unmarshal(bytes.TrimSpace(out), &result) != nil {
		return "", errors.New("agent_failed")
	}
	if result.IsError || !strings.EqualFold(result.Type, "result") || !strings.EqualFold(result.Subtype, "success") {
		text := strings.TrimSpace(result.Result)
		if text == "" {
			text = result.Subtype
		}
		return "", agentError(text)
	}
	answer := strings.TrimSpace(result.Result)
	if answer == "" {
		return "", errors.New("agent_failed")
	}
	return answer, nil
}

func agentError(msg string) error {
	msg = strings.ToLower(msg)
	has := func(parts ...string) bool {
		for _, part := range parts {
			if strings.Contains(msg, part) {
				return true
			}
		}
		return false
	}
	switch {
	case has("invalid model", "model not found", "unknown model", "unsupported model", "model unavailable", "agent_model"):
		return errors.New("agent_model")
	case has("rate limit", "rate_limit", "too many requests", "429"):
		return errors.New("agent_rate_limit")
	case has("credit balance", "quota", "insufficient_quota", "usage limit"):
		return errors.New("agent_quota")
	case has("401", "login", "sign in", "not logged in", "unauthorized", "authentication"):
		return errors.New("agent_login")
	case has("untrusted", "not trusted"):
		return errors.New("agent_untrusted")
	case has("mcp"):
		return errors.New("agent_mcp")
	case has("permission"):
		return errors.New("agent_permission")
	case has("timeout", "timed out"):
		return errors.New("agent_timeout")
	default:
		return errors.New("agent_failed")
	}
}

type AgentModel struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// AgentModels lists model choices for the local tools. Codex exposes its
// catalog through `codex debug models`; Antigravity's running desktop server
// returns its current model picker through GetCascadeModelConfigData. Claude
// Code has no listing command, so its current model IDs are kept here. Any
// tool also accepts a custom model ID.
func (d *Desktop) AgentModels(name string) []AgentModel {
	switch name {
	case "codex":
		return codexModelCatalog()
	case "claude":
		return claudeAgentModels()
	case "antigravity":
		return antigravityModelCatalog()
	}
	return nil
}

func claudeAgentModels() []AgentModel {
	return []AgentModel{
		{ID: "claude-opus-5-6", Label: "Opus 5.6"},
		{ID: "claude-opus-5-5", Label: "Opus 5.5"},
		{ID: "claude-sonnet-5-6", Label: "Sonnet 5.6"},
		{ID: "claude-sonnet-5-5", Label: "Sonnet 5.5"},
		{ID: "claude-fable-5-2", Label: "Fable 5.2"},
		{ID: "claude-haiku-5-5", Label: "Haiku 5.5"},
	}
}

// Used only while Antigravity is closed or its local model list cannot be
// read. Once the app is running, its live catalog replaces these entries.
func antigravityFallbackModels() []AgentModel {
	return []AgentModel{
		{ID: "gemini-4-neon-xhigh", Label: "Gemini Neon (XHigh)"},
		{ID: "gemini-4-carbon-medium", Label: "Gemini Carbon (Medium)"},
		{ID: "gemini-helium-medium", Label: "Gemini Helium (Medium)"},
		{ID: "gemini-4-hydrogen-medium", Label: "Gemini Hydrogen (Medium)"},
		{ID: "gemini-pro-orchestrator-neon", Label: "Orchestrator (Neon)"},
		{ID: "gemini-pro-orchestrator", Label: "Orchestrator (Carbon)"},
		{ID: "claude-opus-5-5-medium", Label: "Claude Opus 5.5 (Medium)"},
		{ID: "claude-sonnet-5-5-medium", Label: "Claude Sonnet 5.5 (Medium)"},
	}
}

func antigravityModelCatalog() []AgentModel {
	hub, err := findAntigravityHub()
	if err != nil {
		return antigravityFallbackModels()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	url := "http://127.0.0.1:" + strconv.Itoa(hub.HTTPPort) + "/exa.language_server_pb.LanguageServerService/GetCascadeModelConfigData"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, strings.NewReader("{}"))
	if err != nil {
		return antigravityFallbackModels()
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-codeium-csrf-token", hub.CSRF)
	resp, err := (&http.Client{Timeout: 3 * time.Second}).Do(req)
	if err != nil {
		return antigravityFallbackModels()
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return antigravityFallbackModels()
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return antigravityFallbackModels()
	}
	if models := parseAntigravityModels(data); len(models) > 0 {
		return models
	}
	return antigravityFallbackModels()
}

// parseAntigravityModels reads the same picker catalog Antigravity shows to
// the signed-in user (model + reasoning level labels, ordered by its sorts).
func parseAntigravityModels(data []byte) []AgentModel {
	var catalog struct {
		Configs []struct {
			Label   string `json:"label"`
			ModelID string `json:"modelId"`
		} `json:"clientModelConfigs"`
		Sorts []struct {
			Groups []struct {
				Labels []string `json:"modelLabels"`
			} `json:"groups"`
		} `json:"clientModelSorts"`
	}
	if json.Unmarshal(data, &catalog) != nil {
		return nil
	}
	byLabel := map[string]AgentModel{}
	var order []string
	seenID := map[string]bool{}
	for _, item := range catalog.Configs {
		id, label := strings.TrimSpace(item.ModelID), strings.TrimSpace(item.Label)
		if id == "" || label == "" || seenID[id] {
			continue
		}
		seenID[id] = true
		byLabel[label] = AgentModel{ID: id, Label: label}
		order = append(order, label)
	}
	if len(order) == 0 {
		return nil
	}
	seen := map[string]bool{}
	var models []AgentModel
	add := func(m AgentModel) {
		if m.ID != "" && !seen[m.ID] {
			seen[m.ID] = true
			models = append(models, m)
		}
	}
	for _, sort := range catalog.Sorts {
		for _, group := range sort.Groups {
			for _, label := range group.Labels {
				if m, ok := byLabel[label]; ok {
					add(m)
				}
			}
		}
	}
	for _, label := range order {
		add(byLabel[label])
	}
	if len(models) == 0 {
		return nil
	}
	return models
}

func parseCodexModels(data []byte) []AgentModel {
	var catalog struct {
		Models []struct {
			Slug        string `json:"slug"`
			DisplayName string `json:"display_name"`
			Visibility  string `json:"visibility"`
		} `json:"models"`
	}
	if json.Unmarshal(data, &catalog) != nil {
		return nil
	}
	seen := map[string]bool{}
	var models []AgentModel
	for _, item := range catalog.Models {
		id := strings.TrimSpace(item.Slug)
		if id == "" || seen[id] || strings.EqualFold(strings.TrimSpace(item.Visibility), "hide") {
			continue
		}
		label := strings.TrimSpace(item.DisplayName)
		if label == "" {
			label = id
		}
		seen[id] = true
		models = append(models, AgentModel{ID: id, Label: label})
	}
	return models
}

func codexModelCatalog() []AgentModel {
	exe := findAgent("codex")
	if exe == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe, "debug", "models")
	cmd.Dir = os.TempDir()
	cmd.WaitDelay = time.Second
	cmd.Env = withSystemProxy(os.Environ())
	configureCLI(cmd)
	out, err := cmd.Output()
	if err != nil {
		return nil
	}
	if i := bytes.IndexByte(out, '{'); i > 0 {
		out = out[i:]
	}
	return parseCodexModels(out)
}

func normalizeModel(model string) (string, error) {
	model = strings.TrimSpace(model)
	if model == "" {
		return "", nil
	}
	if len(model) > 120 || strings.ContainsAny(model, " \t\r\n") || strings.HasPrefix(model, "-") {
		return "", errors.New("agent_model")
	}
	return model, nil
}

func antigravityArgs(title, model, prompt string) []string {
	args := []string{"agentapi", "new-conversation", "--title=" + title}
	if model != "" {
		args = append(args, "--model="+model)
	}
	return append(args, prompt)
}

type antigravityHub struct {
	PID      int    `json:"pid"`
	HTTPPort int    `json:"httpPort"`
	CSRF     string `json:"csrfToken"`
	Version  string `json:"lsVersion"`
}

// Antigravity desktop runs its own local language server. Its bundled
// agentapi uses the signed-in Antigravity account and quota, not agy's.
func antigravityLanguageServer() string {
	home, _ := os.UserHomeDir()
	var paths []string
	switch runtime.GOOS {
	case "windows":
		for _, base := range []string{os.Getenv("LOCALAPPDATA"), filepath.Join(home, "AppData", "Local"), os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)")} {
			if !filepath.IsAbs(base) {
				continue
			}
			paths = append(paths,
				filepath.Join(base, "Programs", "antigravity", "resources", "bin", "language_server.exe"),
				filepath.Join(base, "Antigravity", "resources", "bin", "language_server.exe"))
		}
	case "darwin":
		paths = append(paths,
			"/Applications/Antigravity.app/Contents/Resources/bin/language_server",
			filepath.Join(home, "Applications", "Antigravity.app", "Contents", "Resources", "bin", "language_server"))
	}
	for _, p := range paths {
		if info, err := os.Stat(p); err == nil && info.Mode().IsRegular() {
			return p
		}
	}
	return ""
}

func antigravityHubs(dir string) []antigravityHub {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	type item struct {
		hub antigravityHub
		mod time.Time
	}
	var items []item
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasPrefix(name, "hub_") || !strings.HasSuffix(name, ".json") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			continue
		}
		var hub antigravityHub
		if json.Unmarshal(data, &hub) != nil || hub.HTTPPort <= 0 || hub.HTTPPort > 65535 || hub.CSRF == "" {
			continue
		}
		mod := time.Time{}
		if info, err := entry.Info(); err == nil {
			mod = info.ModTime()
		}
		items = append(items, item{hub, mod})
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].mod.After(items[j].mod) })
	hubs := make([]antigravityHub, len(items))
	for i, it := range items {
		hubs[i] = it.hub
	}
	return hubs
}

func findAntigravityHub() (antigravityHub, error) {
	home, _ := os.UserHomeDir()
	for _, hub := range antigravityHubs(filepath.Join(home, ".gemini", "antigravity", "daemon")) {
		addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(hub.HTTPPort))
		conn, err := net.DialTimeout("tcp", addr, 250*time.Millisecond)
		if err == nil {
			conn.Close()
			return hub, nil
		}
	}
	return antigravityHub{}, errors.New("antigravity_not_running")
}

func antigravityEnv(base []string, hub antigravityHub) []string {
	env := make([]string, 0, len(base)+3)
	for _, entry := range base {
		key := entry
		if i := strings.IndexByte(entry, '='); i >= 0 {
			key = entry[:i]
		}
		switch strings.ToUpper(key) {
		case "ANTIGRAVITY_LS_ADDRESS", "ANTIGRAVITY_CSRF_TOKEN", "ANTIGRAVITY_LS_VERSION":
			continue
		}
		env = append(env, entry)
	}
	return append(env,
		"ANTIGRAVITY_LS_ADDRESS=http://127.0.0.1:"+strconv.Itoa(hub.HTTPPort),
		"ANTIGRAVITY_CSRF_TOKEN="+hub.CSRF,
		"ANTIGRAVITY_LS_VERSION="+hub.Version)
}

func antigravityArg(prompt string) string {
	prompt = strings.ReplaceAll(prompt, "\r\n", " ")
	prompt = strings.ReplaceAll(prompt, "\n", " ")
	prompt = strings.ReplaceAll(prompt, "\r", " ")
	return strings.TrimSpace(prompt)
}

func parseAntigravityConversation(out []byte) (string, string) {
	var result struct {
		Response struct {
			NewConversation struct {
				ConversationID string `json:"conversationId"`
			} `json:"newConversation"`
			Error   string `json:"error"`
			Message string `json:"message"`
		} `json:"response"`
		ConversationID string `json:"conversationId"`
		Error          string `json:"error"`
		Message        string `json:"message"`
	}
	if json.Unmarshal(out, &result) != nil {
		return "", ""
	}
	id := result.Response.NewConversation.ConversationID
	if id == "" {
		id = result.ConversationID
	}
	message := result.Response.Error
	if message == "" {
		message = result.Response.Message
	}
	if message == "" {
		message = result.Error
	}
	if message == "" {
		message = result.Message
	}
	return id, message
}

func antigravityTranscriptAnswer(data []byte) (string, string) {
	var answer, failure string
	for _, line := range bytes.Split(data, []byte("\n")) {
		line = bytes.TrimSpace(line)
		if len(line) == 0 {
			continue
		}
		var row struct {
			Type    string `json:"type"`
			Status  string `json:"status"`
			Content string `json:"content"`
		}
		if json.Unmarshal(line, &row) != nil || row.Type != "PLANNER_RESPONSE" {
			continue
		}
		status := strings.ToUpper(strings.TrimSpace(row.Status))
		content := strings.TrimSpace(row.Content)
		switch status {
		case "DONE":
			if content != "" {
				answer = content
				failure = ""
			}
		case "ERROR", "FAILED", "CANCELLED":
			if content != "" {
				failure = content
			} else {
				failure = status
			}
		}
	}
	return answer, failure
}

func antigravityTranscriptPath(id string) (string, error) {
	if id == "" || strings.ContainsAny(id, `/\..`) {
		return "", errors.New("antigravity_failed")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", unavailable
	}
	return filepath.Join(home, ".gemini", "antigravity", "brain", id, ".system_generated", "logs", "transcript.jsonl"), nil
}

func waitAntigravityAnswer(ctx context.Context, transcript string) (string, error) {
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	var lastMod time.Time
	var lastSize int64 = -1
	var stableSince time.Time
	for {
		select {
		case <-ctx.Done():
			return "", errors.New("cancelled_or_timed_out")
		case <-ticker.C:
			info, err := os.Stat(transcript)
			if err != nil || info.IsDir() {
				continue
			}
			if info.Size() != lastSize || !info.ModTime().Equal(lastMod) {
				lastSize, lastMod = info.Size(), info.ModTime()
				stableSince = time.Now()
				continue
			}
			if time.Since(stableSince) < 900*time.Millisecond {
				continue
			}
			data, err := os.ReadFile(transcript)
			if err != nil {
				continue
			}
			answer, failure := antigravityTranscriptAnswer(data)
			if answer != "" {
				return answer, nil
			}
			if failure != "" {
				return "", agentError(failure)
			}
		}
	}
}

func runAntigravityPrompt(ctx context.Context, prompt, title, model string) (string, error) {
	model, err := normalizeModel(model)
	if err != nil {
		return "", err
	}
	prompt = antigravityArg(prompt)
	if len([]rune(prompt)) > 24000 {
		return "", errors.New("antigravity_too_long")
	}
	ls := antigravityLanguageServer()
	if ls == "" {
		return "", errors.New("antigravity_not_running")
	}
	hub, err := findAntigravityHub()
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, ls, antigravityArgs(title, model, prompt)...)
	cmd.Dir = os.TempDir()
	cmd.WaitDelay = 3 * time.Second
	cmd.Env = antigravityEnv(os.Environ(), hub)
	configureCLI(cmd)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, runErr := cmd.Output()
	if ctx.Err() != nil {
		return "", errors.New("cancelled_or_timed_out")
	}
	id, message := parseAntigravityConversation(out)
	if id == "" {
		text := message
		if text == "" {
			text = strings.TrimSpace(stderr.String() + " " + string(out))
		}
		if text == "" && runErr != nil {
			text = runErr.Error()
		}
		return "", agentError(text)
	}
	transcript, err := antigravityTranscriptPath(id)
	if err != nil {
		return "", err
	}
	return waitAntigravityAnswer(ctx, transcript)
}
