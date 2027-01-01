package main

import "strings"

// withSystemProxy returns a child-process environment that honours the user's
// Windows system proxy when no proxy variables are already set. Codex CLI and
// Node-based CLIs do not reliably read the Windows Internet Settings
// registry themselves, so without this a machine that reaches the internet
// through a local proxy can hang until the request times out.
func withSystemProxy(env []string) []string {
	if hasProxyEnv(env) {
		return env
	}
	httpProxy, httpsProxy := systemProxyURLs()
	if httpProxy == "" && httpsProxy == "" {
		return env
	}
	out := append([]string{}, env...)
	if httpProxy != "" {
		out = append(out, "HTTP_PROXY="+httpProxy)
	}
	if httpsProxy != "" {
		out = append(out, "HTTPS_PROXY="+httpsProxy)
	}
	return out
}

func hasProxyEnv(env []string) bool {
	for _, item := range env {
		name, value, ok := strings.Cut(item, "=")
		if !ok || strings.TrimSpace(value) == "" {
			continue
		}
		switch strings.ToUpper(strings.TrimSpace(name)) {
		case "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY":
			return true
		}
	}
	return false
}

// parseProxyServer understands both the plain "host:port" form of the
// Windows ProxyServer value and the per-protocol
// "http=host:port;https=host:port;socks=host:port" form.
func parseProxyServer(server string) (httpProxy, httpsProxy string) {
	server = strings.TrimSpace(server)
	if server == "" {
		return "", ""
	}
	normalize := func(value string) string {
		value = strings.TrimSpace(value)
		if value == "" {
			return ""
		}
		if strings.Contains(value, "://") {
			return value
		}
		return "http://" + value
	}
	if !strings.ContainsAny(server, "=;") {
		url := normalize(server)
		return url, url
	}
	var httpURL, httpsURL, socksURL string
	for _, part := range strings.Split(server, ";") {
		key, value, ok := strings.Cut(part, "=")
		if !ok {
			continue
		}
		switch strings.ToLower(strings.TrimSpace(key)) {
		case "http":
			httpURL = normalize(value)
		case "https":
			httpsURL = normalize(value)
		case "socks":
			value = strings.TrimSpace(value)
			if value != "" {
				if strings.Contains(value, "://") {
					socksURL = value
				} else {
					socksURL = "socks5://" + value
				}
			}
		}
	}
	if httpURL == "" {
		httpURL = httpsURL
	}
	if httpsURL == "" {
		httpsURL = httpURL
	}
	if httpURL == "" && httpsURL == "" {
		httpURL, httpsURL = socksURL, socksURL
	}
	return httpURL, httpsURL
}
