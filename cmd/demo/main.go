//go:build js && wasm

// Command demo runs the redaction in the browser, for the GitHub Pages demo. web/src/demo.ts calls it through the
// global object memento; each function takes a string and returns JSON: {"result": …} or {"error": "…"}.
package main

import (
	"context"
	"encoding/json"
	"syscall/js"

	"github.com/MeheheCedy22/memento-redact/internal/redactor"
	"github.com/MeheheCedy22/memento-redact/internal/rules"
)

func main() {
	js.Global().Set("memento", map[string]any{
		"presets": call(func(in string) (any, error) { return rules.ParseDefaults([]byte(in)) }),
		"parse":   call(func(in string) (any, error) { return rules.Parse([]byte(in)) }),
		"yaml":    call(yaml),
		"preview": call(preview),
	})
	select {} // keep the functions alive
}

func call(f func(string) (any, error)) js.Func {
	return js.FuncOf(func(_ js.Value, args []js.Value) any {
		result, err := f(args[0].String())
		reply := map[string]any{"result": result}
		if err != nil {
			reply = map[string]any{"error": err.Error()}
		}
		data, err := json.Marshal(reply)
		if err != nil {
			data, _ = json.Marshal(map[string]string{"error": err.Error()})
		}
		return string(data)
	})
}

// preview does what the server's POST /v1/preview does with a JSON body.
func preview(in string) (any, error) {
	var req struct {
		Text     string           `json:"text"`
		Rulesets []*rules.Ruleset `json:"rulesets"`
		Known    []redactor.Entry `json:"known"`
	}
	if err := json.Unmarshal([]byte(in), &req); err != nil {
		return nil, err
	}
	if err := rules.Compile(req.Rulesets); err != nil {
		return nil, err
	}
	res, err := redactor.Redact(context.Background(), req.Text, req.Rulesets, req.Known)
	if err != nil {
		return nil, err
	}
	return struct {
		redactor.Result
		Warnings []rules.Warning `json:"warnings,omitempty"`
	}{res, rules.Lint(req.Rulesets)}, nil
}

// yaml does what the server's GET /v1/rulesets?format=yaml does with the given rulesets.
func yaml(in string) (any, error) {
	sets, err := rules.Parse([]byte(in))
	if err != nil {
		return nil, err
	}
	data, err := rules.Marshal(sets)
	return string(data), err
}
