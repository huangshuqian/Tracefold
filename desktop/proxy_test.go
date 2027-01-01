package main

import "testing"

func TestParseProxyServer(t *testing.T) {
	cases := []struct {
		in          string
		http, https string
	}{
		{"127.0.0.1:7897", "http://127.0.0.1:7897", "http://127.0.0.1:7897"},
		{"http=127.0.0.1:7897;https=127.0.0.1:7898", "http://127.0.0.1:7897", "http://127.0.0.1:7898"},
		{"https=proxy.local:8443", "http://proxy.local:8443", "http://proxy.local:8443"},
		{"http=127.0.0.1:7897;socks=127.0.0.1:7899", "http://127.0.0.1:7897", "http://127.0.0.1:7897"},
		{"socks=127.0.0.1:7899", "socks5://127.0.0.1:7899", "socks5://127.0.0.1:7899"},
		{"http://127.0.0.1:7897", "http://127.0.0.1:7897", "http://127.0.0.1:7897"},
		{"", "", ""},
	}
	for _, tc := range cases {
		httpProxy, httpsProxy := parseProxyServer(tc.in)
		if httpProxy != tc.http || httpsProxy != tc.https {
			t.Fatalf("parseProxyServer(%q) = %q, %q; want %q, %q", tc.in, httpProxy, httpsProxy, tc.http, tc.https)
		}
	}
}

func TestWithSystemProxyRespectsExistingEnv(t *testing.T) {
	env := []string{"HTTPS_PROXY=http://127.0.0.1:1234", "PATH=C:\\Windows"}
	got := withSystemProxy(env)
	if len(got) != len(env) || got[0] != env[0] || got[1] != env[1] {
		t.Fatalf("existing proxy env changed: %v", got)
	}
}
