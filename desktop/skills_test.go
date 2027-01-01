package main

import "testing"

func TestOfficialSkillPath(t *testing.T) {
	cases := map[string]bool{
		`C:\Users\me\.codex\skills\.system\imagegen\SKILL.md`:                true,
		`C:\Users\me\.gemini\antigravity\builtin\skills\automation\SKILL.md`: true,
		`C:\Users\me\.codex\plugins\cache\pack\skills\foo\SKILL.md`:          true,
		`C:\Users\me\.gemini\config\plugins\pack\skills\foo\SKILL.md`:        true,
		`C:\Users\me\.codex\skills\imagegen\SKILL.md`:                        false,
		`E:\Work\demo\.codex\skills\review\SKILL.md`:                         false,
		`E:\Work\demo\.agents\skills\config\SKILL.md`:                        false,
	}
	for path, want := range cases {
		if got := officialSkillPath(path); got != want {
			t.Fatalf("%q: got %v, want %v", path, got, want)
		}
	}
}
