//go:build js && wasm

package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/MeheheCedy22/memento-redact/internal/rules"
)

// Run with: GOOS=js GOARCH=wasm PATH="$(go env GOROOT)/lib/wasm:$PATH" go test ./cmd/demo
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
