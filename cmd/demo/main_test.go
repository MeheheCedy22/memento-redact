//go:build js && wasm

package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/MeheheCedy22/memento-redact/internal/rules"
)

// Run with: make test-demo (it runs in Node, with a trimmed environment)
func TestPreviewWithPresets(t *testing.T) {
	data, err := os.ReadFile("../../config/default-rulesets.yml")
	if err != nil {
		t.Fatal(err)
	}
	sets, err := rules.ParseDefaults(data)
	if err != nil {
		t.Fatal(err)
	}
	req, _ := json.Marshal(map[string]any{"text": "ip 8.8.8.8 and 10.0.0.1", "rulesets": sets})
	out, err := preview(string(req))
	if err != nil {
		t.Fatal(err)
	}
	got, _ := json.Marshal(out)
	if !strings.Contains(string(got), `"redacted":"ip [IP_1] and 10.0.0.1"`) {
		t.Errorf("preview = %s", got)
	}
	if _, err := preview(`{"text":"x","rulesets":[{"name":"bad","enabled":true,"rules":[{"name":"r","enabled":true,"type":"regex","patterns":["("]}]}]}`); err == nil {
		t.Error("an invalid regex must be an error")
	}
}

// The demo's export must be the file the server's GET /v1/rulesets?format=yaml writes.
func TestYAMLMatchesServer(t *testing.T) {
	data, err := os.ReadFile("../../config/default-rulesets.yml")
	if err != nil {
		t.Fatal(err)
	}
	sets, err := rules.ParseDefaults(data)
	if err != nil {
		t.Fatal(err)
	}
	want, err := rules.Marshal(sets)
	if err != nil {
		t.Fatal(err)
	}
	in, _ := json.Marshal(sets) // the browser sends the rulesets as JSON
	got, err := yaml(string(in))
	if err != nil || got != string(want) {
		t.Errorf("yaml = %v, %v; want the server's file", got, err)
	}
}
