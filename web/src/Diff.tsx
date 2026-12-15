import type { FieldChange, RuleChange, SetChange } from './changes'

const label = { added: 'new', removed: 'removed', changed: 'changed' }

function Fields({ fields }: { fields: FieldChange[] }) {
  if (!fields.length) return null
  return (
    <table className="diff-fields">
      <tbody>
        {fields.map((f) => (
          <tr key={f.field}>
            <th>{f.field}</th>
            <td>
              {f.removed.map((v, k) => <div key={`-${k}`} className="del">{v}</div>)}
              {f.added.map((v, k) => <div key={`+${k}`} className="ins">{v}</div>)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const Head = ({ change }: { change: RuleChange }) => (
  <>
    <span className={`diff-kind ${change.kind}`}>{label[change.kind]}</span> {change.name || 'Unnamed'}
  </>
)

const Rules = ({ rules, open }: { rules: RuleChange[]; open: boolean }) =>
  rules.map((rule) =>
    rule.fields.length ? (
      <details key={rule.name} className="diff-rule" open={open}>
        <summary><Head change={rule} /></summary>
        <Fields fields={rule.fields} />
      </details>
    ) : (
      <div key={rule.name} className="diff-rule"><Head change={rule} /></div>
    ),
  )

// The changes between two versions of the rulesets, colored by kind: green new, red removed, amber changed.
// notes: a short muted text after a ruleset's name, by name
export default function Diff({ changes, notes = {} }: { changes: SetChange[]; notes?: Record<string, string> }) {
  if (!changes.length) return <p className="muted">No changes.</p>
  const count = (kind: SetChange['kind']) => changes.filter((c) => c.kind === kind).length
  const summary = (['added', 'changed', 'removed'] as const).filter(count).map((kind) => `${count(kind)} ${label[kind]}`)
  return (
    <div className="diff">
      <p className="muted">Rulesets: {summary.join(' · ')}</p>
      {changes.map((set) => (
        <section key={set.name} className={`diff-set ${set.kind}`}>
          <h3>
            <Head change={set} />
            {notes[set.name] && <span className="muted"> · {notes[set.name]}</span>}
          </h3>
          <Fields fields={set.fields} />
          {set.kind === 'removed' ? (
            // the whole ruleset goes: its rule names only on request
            <details className="diff-rule">
              <summary className="muted">{set.rules.length} {set.rules.length === 1 ? 'rule' : 'rules'}</summary>
              <Rules rules={set.rules} open={false} />
            </details>
          ) : (
            <Rules rules={set.rules} open={set.kind === 'changed'} />
          )}
        </section>
      ))}
    </div>
  )
}
