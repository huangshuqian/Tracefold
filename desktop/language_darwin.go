package main

/*
#cgo LDFLAGS: -framework CoreFoundation
#include <CoreFoundation/CoreFoundation.h>

static int primaryIsChinese(void) {
	CFArrayRef languages = CFLocaleCopyPreferredLanguages();
	if (!languages) return 0;
	int chinese = 0;
	if (CFArrayGetCount(languages)) {
		CFStringRef first = (CFStringRef)CFArrayGetValueAtIndex(languages, 0);
		chinese = CFEqual(first, CFSTR("zh")) || CFStringHasPrefix(first, CFSTR("zh-"));
	}
	CFRelease(languages);
	return chinese;
}
*/
import "C"

func (d *Desktop) SystemLanguage() string {
	if C.primaryIsChinese() != 0 {
		return "zh"
	}
	return "en"
}
