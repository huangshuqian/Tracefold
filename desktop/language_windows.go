package main

import "syscall"

// The WebView language can differ from the user's Windows display language.
func (d *Desktop) SystemLanguage() string {
	id, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage").Call()
	if id&0x3ff == 4 {
		return "zh"
	}
	return "en"
}
