package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCorruptedSettingsAreQuarantined(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("CONDUIT_DATA_DIR", dir)
	if err := os.WriteFile(filepath.Join(dir, "conduit.json"), []byte("{ not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := NewStore()
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	if len(s.Warnings()) == 0 {
		t.Fatal("expected a warning about the corrupted settings")
	}
	if s.GetSettings().ThemeID == "" {
		t.Fatal("default settings were not applied")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range entries {
		if strings.Contains(e.Name(), ".corrupt-") {
			found = true
		}
	}
	if !found {
		t.Fatal("corrupted settings were not backed up")
	}
}

func TestMergeSettingsThemeIDs(t *testing.T) {
	def := defaultSettings()
	if def.ThemeID != "system" {
		t.Fatalf("default theme = %q, want system", def.ThemeID)
	}
	cases := map[string]string{
		"nord":           "black",
		"solarized-dark": "black",
		"oled":           "black",
		"dark":           "black",
		"light":          "light",
		"black":          "black",
		"system":         "system",
		"bogus":          def.ThemeID,
		"":               def.ThemeID,
	}
	for in, want := range cases {
		got := mergeSettings(def, Settings{ThemeID: in}, map[string]interface{}{"themeId": in}).ThemeID
		if got != want {
			t.Errorf("mergeSettings(themeId=%q) = %q, want %q", in, got, want)
		}
	}
}
