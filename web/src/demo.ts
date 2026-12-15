// The GitHub Pages demo: api runs the Go redaction compiled to WebAssembly (cmd/demo), and rules live in this browser.
// Built only by `make demo`, which puts wasm_exec.js and memento.wasm into src/wasm.
import './wasm/wasm_exec.js'
import wasmUrl from './wasm/memento.wasm?url'
import presetsFile from '../../config/default-rulesets.yml?raw'
import { api, type MapEntry, type PreviewResult, type Ruleset } from './api'
import { load, store } from './storage'

type Go = { importObject: WebAssembly.Imports; run: (instance: WebAssembly.Instance) => Promise<void> }
type Memento = Record<'presets' | 'parse' | 'yaml' | 'preview', (input: string) => string>
const global = globalThis as unknown as { Go: new () => Go; memento: Memento }

function call<T>(name: keyof Memento, input: string): T {
  const reply = JSON.parse(global.memento[name](input)) as { result?: T; error?: string }
  if (reply.error !== undefined) throw new Error(reply.error)
  return reply.result as T
}

const presets = () => call<Ruleset[]>('presets', presetsFile)

function keep(sets: Ruleset[]): Ruleset[] {
  const checked = call<Ruleset[]>('parse', JSON.stringify(sets))
  store('demoRules', checked)
  return checked
}

function saved(): Ruleset[] {
  try {
    return call<Ruleset[]>('parse', JSON.stringify(load('demoRules', null) ?? presets()))
  } catch {
    return presets() // unreadable rules from an older demo: start over
  }
}

export async function install() {
  // Pages cannot forbid framing, so another site could show the demo in a frame and trick clicks on it.
  if (window.top !== window.self) {
    const link = Object.assign(document.createElement('a'), { href: location.href, target: '_blank', rel: 'noopener', textContent: 'Open the memento-redact demo' })
    document.getElementById('root')?.replaceChildren(link)
    return new Promise<never>(() => {}) // the app never starts here
  }
  const go = new global.Go()
  const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), go.importObject)
  void go.run(instance) // registers globalThis.memento, then waits for calls
  // shortcut: redaction runs on the page's thread, so a paste of several MiB freezes the page for seconds; move it to a Worker if that matters
  Object.assign(api, {
    rulesets: async () => saved(),
    defaults: async () => presets(),
    reset: async () => keep(presets()),
    save: async (sets: Ruleset[]) => keep(sets),
    // as the server's GET /v1/rulesets?format=yaml&name=
    exportYaml: async (name?: string) => {
      const sets = saved().filter((s) => name === undefined || s.name.toLowerCase() === name.toLowerCase())
      if (name !== undefined && !sets.length) throw new Error(`ruleset ${JSON.stringify(name)} not found`)
      return call<string>('yaml', JSON.stringify(sets))
    },
    parse: async (file: string) => call<Ruleset[]>('parse', file),
    preview: async (text: string, rulesets: Ruleset[], known: MapEntry[], signal: AbortSignal) => {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      return call<PreviewResult>('preview', JSON.stringify({ text, rulesets, known }))
    },
  } satisfies typeof api)
}
