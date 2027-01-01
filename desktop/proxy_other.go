//go:build !windows

package main

func systemProxyURLs() (string, string) { return "", "" }
