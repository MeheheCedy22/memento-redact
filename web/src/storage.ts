import type { Ruleset } from './api'
import { mergeRulesets, type Profile } from './rulesets'

// Per-browser settings (saved reasons, profiles, text box height, the import/export baseline), and the demo's rules. Storage can be missing or full,
// e.g. in private mode: then load returns fallback and store keeps nothing, so the value lasts until reload.
// The demo is safe in localStorage only on its own origin (redact.cederle.com): all pages on a github.io account share one.
const box = () => localStorage
export function load(key: string, fallback: unknown): unknown {
  try {
    const raw = box().getItem(key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function store(key: string, value: unknown) {
  try {
    box().setItem(key, JSON.stringify(value))
  } catch {
    // see above
  }
}

// The user's own debug reasons.
export function savedReasons(): string[] {
  const list = load('debugReasons', [])
  return Array.isArray(list) ? list.filter((r): r is string => typeof r === 'string') : []
}

export const saveReasons = (list: string[]) => store('debugReasons', list)

export function savedProfiles(): Profile[] {
  const list = load('profiles', [])
  return Array.isArray(list) ? list.filter((p): p is Profile => typeof p?.name === 'string' && Array.isArray(p?.switches)) : []
}

export const saveProfiles = (list: Profile[]) => store('profiles', list)

// The height in pixels of the text boxes on the Redact and Restore pages, as last dragged.
export function savedPairHeight(): number | null {
  const height = load('pairHeight', null)
  return typeof height === 'number' && height > 0 ? height : null
}

export const savePairHeight = (height: number) => store('pairHeight', height)

// Each ruleset as it was last imported or exported in this browser, and when: the Library's Changes compares with it.
export type Baseline = { sets: Ruleset[]; when: Record<string, { at: string; via: 'import' | 'export' }> }

export function savedBaseline(): Baseline {
  const b = load('baseline', null) as Baseline | null
  return Array.isArray(b?.sets) && typeof b?.when === 'object' && b.when !== null ? b : { sets: [], when: {} }
}

// recordBaseline keeps sets as they were imported or exported now. With all, they are the whole library: the rest is forgotten.
export function recordBaseline(sets: Ruleset[], via: 'import' | 'export', all: boolean) {
  const old: Baseline = all ? { sets: [], when: {} } : savedBaseline()
  const at = new Date().toISOString()
  store('baseline', { sets: mergeRulesets(old.sets, sets, false), when: { ...old.when, ...Object.fromEntries(sets.map((s) => [s.name, { at, via }])) } })
}
