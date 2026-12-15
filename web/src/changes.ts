import type { Rule, Ruleset } from './api'

// A changed field with its old and new values. For a list (patterns, samples), only the items that differ.
export type FieldChange = { field: string; removed: string[]; added: string[] }
export type RuleChange = { kind: 'added' | 'removed' | 'changed'; name: string; fields: FieldChange[] }
export type SetChange = RuleChange & { rules: RuleChange[] }

type Fields = Record<string, unknown>

// A missing side (a new or removed item) has no values. '' and an empty list count as missing, as in App's unsaved check.
function values(item: Fields | undefined, field: string, other: Fields | undefined): string[] {
  if (!item) return []
  const value = item[field]
  if (typeof value === 'boolean' || typeof other?.[field] === 'boolean') return [value ? 'on' : 'off']
  if (value === undefined || value === null || value === '') return []
  return Array.isArray(value) ? value.map(String) : [String(value)]
}

function fields(before: Fields | undefined, after: Fields | undefined, skip: string[]): FieldChange[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter((k) => !skip.includes(k))
  return keys.flatMap((field) => {
    const old = values(before, field, after)
    const now = values(after, field, before)
    const list = Array.isArray(before?.[field]) || Array.isArray(after?.[field])
    const removed = list ? old.filter((v) => !now.includes(v)) : old
    const added = list ? now.filter((v) => !old.includes(v)) : now
    const same = list ? removed.length + added.length === 0 : old[0] === now[0]
    return same ? [] : [{ field, removed, added }]
  })
}

function diffRules(before: Rule[], after: Rule[]): RuleChange[] {
  const changes = after.flatMap<RuleChange>((rule) => {
    const old = before.find((r) => r.name === rule.name)
    const changed = fields(old, rule, ['name'])
    if (!old) return [{ kind: 'added', name: rule.name, fields: changed }]
    return changed.length ? [{ kind: 'changed', name: rule.name, fields: changed }] : []
  })
  const gone = before.filter((r) => !after.some((n) => n.name === r.name))
  return [...changes, ...gone.map((r) => ({ kind: 'removed' as const, name: r.name, fields: [] }))]
}

// diffRulesets lists what turns before into after. Rulesets and rules are matched by name.
export function diffRulesets(before: Ruleset[], after: Ruleset[]): SetChange[] {
  const changes = after.flatMap<SetChange>((set) => {
    const old = before.find((s) => s.name === set.name)
    if (!old) return [{ kind: 'added', name: set.name, fields: fields(undefined, set, ['name', 'rules']), rules: diffRules([], set.rules) }]
    const changed = fields(old, set, ['name', 'rules'])
    // equal overlapping matches go to the earlier rule, so moving one can change the result
    const kept = (from: Rule[], to: Rule[]) => from.map((r) => r.name).filter((n) => to.some((r) => r.name === n))
    const [was, is] = [kept(old.rules, set.rules), kept(set.rules, old.rules)]
    if (was.join('\u0000') !== is.join('\u0000')) changed.push({ field: 'rule order', removed: [was.join(', ')], added: [is.join(', ')] })
    const rules = diffRules(old.rules, set.rules)
    return changed.length || rules.length ? [{ kind: 'changed', name: set.name, fields: changed, rules }] : []
  })
  const gone = before.filter((s) => !after.some((n) => n.name === s.name))
  return [...changes, ...gone.map((s) => ({ kind: 'removed' as const, name: s.name, fields: [], rules: diffRules(s.rules, []) }))]
}
