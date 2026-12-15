import { useRef, useState } from 'react'
import { api, demo, errorText, type Ruleset } from './api'
import Diff from './Diff'
import { diffRulesets } from './changes'
import Export from './Export'
import { mergeRulesets, switchRuleset } from './rulesets'
import { recordBaseline, savedBaseline, type Baseline } from './storage'

type Props = {
  sets: Ruleset[]
  // the Rules page's rulesets, with unsaved edits
  draft: Ruleset[]
  busy: boolean
  // changes the stored rulesets at once
  onStore: (change: (sets: Ruleset[]) => Ruleset[]) => void
}

// The rulesets stored on the server. Unlike the Rules page, every action here is saved at once.
export default function Library({ sets, draft, busy, onStore }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const importDialog = useRef<HTMLDialogElement>(null)
  const [incoming, setIncoming] = useState<Ruleset[]>([])
  const [chosen, setChosen] = useState<boolean[]>([])
  const [importError, setImportError] = useState('')
  const [replaceAll, setReplaceAll] = useState(false)
  const changesDialog = useRef<HTMLDialogElement>(null)
  const [baseline, setBaseline] = useState<Baseline>({ sets: [], when: {} })
  const known = (name: string) => baseline.when[name] !== undefined
  const sinceBaseline = diffRulesets(baseline.sets, draft.filter((s) => known(s.name)))
  const notes = Object.fromEntries(
    Object.entries(baseline.when).map(([name, w]) => [name, `${w.via === 'import' ? 'imported' : 'exported'} ${new Date(w.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`]),
  )
  const result = mergeRulesets(sets, incoming.filter((_, k) => chosen[k]), replaceAll)

  // Reads a rules file on the server (it checks every rule) and lets the user pick what to store from it.
  async function readFile(file: File) {
    try {
      const parsed = await api.parse(await file.text())
      setIncoming(parsed)
      setChosen(parsed.map(() => true))
      setReplaceAll(false)
      setImportError('')
      importDialog.current?.showModal()
    } catch (e) {
      setImportError(errorText(e))
    }
  }

  function finishImport() {
    if (replaceAll && !confirm('Delete all stored rulesets except the picked ones?\n\nExport first if you want a copy.')) return
    const taken = incoming.filter((_, k) => chosen[k])
    onStore((current) => mergeRulesets(current, taken, replaceAll))
    recordBaseline(taken, 'import', replaceAll)
    importDialog.current?.close()
  }

  return (
    <main className="rules-page">
      <div className="toolbar">
        <span className="muted spacer">{demo ? 'Ticked rulesets apply at once. They are kept in this browser.' : 'Ticked rulesets apply at once, on every device and in the CLI.'}</span>
        <button
          onClick={() => {
            setBaseline(savedBaseline())
            changesDialog.current?.showModal()
          }}
          title="What changed since each ruleset was last imported or exported in this browser."
        >
          Changes…
        </button>
        <Export saved={sets} draft={draft} disabled={busy} />
        <button onClick={() => fileInput.current?.click()} disabled={busy} title="Store rulesets from a YAML or JSON file.">
          Import…
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".yml,.yaml,.json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) await readFile(file)
          }}
        />
      </div>

      {importError && <p className="error" role="alert">Import: {importError}</p>}

      {sets.map((set) => (
        <div key={set.name} className={`stored ${set.enabled ? '' : 'off'}`}>
          <label title={set.description}>
            <input
              type="checkbox"
              checked={set.enabled}
              disabled={busy}
              onChange={() => onStore((current) => switchRuleset(current, set.name, !set.enabled))}
            />
            {set.name}
          </label>
          <span className="muted spacer">
            {set.rules.length} {set.rules.length === 1 ? 'rule' : 'rules'}{set.description ? ` · ${set.description}` : ''}
          </span>
          <Export saved={sets} draft={draft} name={set.name} disabled={busy} />
          <button
            className="danger"
            disabled={busy}
            onClick={() => confirm(`Delete ${set.name}?`) && onStore((current) => current.filter((s) => s.name !== set.name))}
          >
            Delete
          </button>
        </div>
      ))}

      <dialog ref={changesDialog} aria-labelledby="changes-title">
        <h2 id="changes-title">Changes since the last import or export</h2>
        {Object.keys(baseline.when).length === 0 ? (
          <p className="muted">Nothing was imported or exported in this browser yet.</p>
        ) : (
          <>
            <p className="muted">
              Each ruleset as last imported or exported in this browser, compared with your rules now{diffRulesets(sets, draft).length ? ', unsaved edits included' : ''}.
            </p>
            <Diff changes={sinceBaseline} notes={notes} />
            {draft.some((s) => known(s.name) && !sinceBaseline.some((c) => c.name === s.name)) && (
              <p className="muted">
                Unchanged: {draft.filter((s) => known(s.name) && !sinceBaseline.some((c) => c.name === s.name)).map((s) => `${s.name} (${notes[s.name]})`).join(', ')}
              </p>
            )}
            {draft.some((s) => !known(s.name)) && (
              <p className="muted">Never imported or exported here: {draft.filter((s) => !known(s.name)).map((s) => s.name).join(', ')}</p>
            )}
          </>
        )}
        <div className="toolbar">
          <span className="spacer" />
          <button onClick={() => changesDialog.current?.close()}>Close</button>
        </div>
      </dialog>

      <dialog ref={importDialog} aria-labelledby="import-title">
        <h2 id="import-title">Import rulesets</h2>
        <p className="muted">Pick what to store. Rename one to keep it next to a stored ruleset of the same name.</p>
        {incoming.map((set, k) => (
          <div key={k} className="pick">
            <input
              type="checkbox"
              checked={chosen[k] ?? false}
              onChange={(e) => setChosen(chosen.map((c, j) => (j === k ? e.target.checked : c)))}
              aria-label={`Store ${set.name}`}
            />
            <input value={set.name} onChange={(e) => setIncoming(incoming.map((s, j) => (j === k ? { ...s, name: e.target.value } : s)))} aria-label="Ruleset name" />
            <span className="muted">
              {set.rules.length} {set.rules.length === 1 ? 'rule' : 'rules'}
              {sets.some((s) => s.name === set.name) ? ', replaces the stored one' : ''}
            </span>
          </div>
        ))}
        <div className="toolbar">
          <label title="Store the picked rulesets. One with the same name as a stored ruleset replaces it.">
            <input type="radio" name="import-mode" checked={!replaceAll} onChange={() => setReplaceAll(false)} /> Add
          </label>
          <label title="The picked rulesets replace all stored ones.">
            <input type="radio" name="import-mode" checked={replaceAll} onChange={() => setReplaceAll(true)} /> Replace all
          </label>
        </div>
        <h3>Changes to the stored rulesets</h3>
        <Diff changes={diffRulesets(sets, result)} />
        <div className="toolbar">
          <button className={replaceAll ? 'danger' : 'primary'} onClick={finishImport} disabled={!chosen.some(Boolean)}>
            {replaceAll ? 'Replace all' : 'Add'}
          </button>
          <span className="spacer" />
          <button onClick={() => importDialog.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </main>
  )
}
