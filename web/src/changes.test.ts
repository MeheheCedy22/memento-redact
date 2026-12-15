// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffRulesets } from './changes.ts'

const rule = (name: string, patterns: string[], extra = {}) => ({ name, enabled: true, type: 'words' as const, patterns, placeholder: '[X_#]', ...extra })
const set = (name: string, rules = [rule('r', ['a'])], extra = {}) => ({ name, enabled: true, rules, ...extra })

test('equal rulesets have no changes; empty and false fields count as missing', () => {
  assert.deepEqual(diffRulesets([set('A', [rule('r', ['a'], { keep: '' })])], [set('A', [rule('r', ['a'], { random: false })])]), [])
})

test('new, removed and changed rulesets and rules, with only the list items that differ', () => {
  const before = [set('A', [rule('r', ['a', 'b']), rule('old', ['x'])]), set('Gone')]
  const after = [set('A', [rule('r', ['b', 'c'], { enabled: false }), rule('new', ['y'])], { description: 'd' }), set('New')]
  const changes = diffRulesets(before, after)
  assert.deepEqual(changes.map((c) => [c.kind, c.name]), [['changed', 'A'], ['added', 'New'], ['removed', 'Gone']])
  assert.deepEqual(changes[0].fields, [{ field: 'description', removed: [], added: ['d'] }])
  assert.deepEqual(changes[0].rules.map((r) => [r.kind, r.name]), [['changed', 'r'], ['added', 'new'], ['removed', 'old']])
  assert.deepEqual(changes[0].rules[0].fields, [
    { field: 'enabled', removed: ['on'], added: ['off'] },
    { field: 'patterns', removed: ['a'], added: ['c'] },
  ])
})

test('moving a rule is a change', () => {
  const [a, b] = [rule('a', ['1']), rule('b', ['2'])]
  assert.deepEqual(diffRulesets([set('S', [a, b])], [set('S', [b, a])])[0].fields, [{ field: 'rule order', removed: ['a, b'], added: ['b, a'] }])
})
