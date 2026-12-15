import { useRef, useState } from 'react'
import { api, errorText, type Ruleset } from './api'
import Diff from './Diff'
import { diffRulesets, type SetChange } from './changes'
import { recordBaseline } from './storage'

type Props = {
  saved: Ruleset[]
  draft: Ruleset[]
  // one ruleset by name; without it the whole library
  name?: string
  disabled?: boolean
}

export function download(text: string, file: string) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/yaml' })), download: file })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// Downloads the saved rulesets as YAML. If the Rules page has unsaved edits, it first shows what the file leaves out.
export default function Export({ saved, draft, name, disabled }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [changes, setChanges] = useState<SetChange[]>([])
  const [error, setError] = useState('')
  const pick = (sets: Ruleset[]) => (name === undefined ? sets : sets.filter((s) => s.name === name))

  async function save() {
    try {
      const text = await api.exportYaml(name)
      download(text, name === undefined ? 'memento-rulesets.yml' : `${name}.yml`)
      recordBaseline(await api.parse(text), 'export', name === undefined)
      dialog.current?.close()
    } catch (e) {
      setError(errorText(e))
      if (!dialog.current?.open) dialog.current?.showModal()
    }
  }

  function start() {
    const unsaved = diffRulesets(pick(saved), pick(draft))
    setChanges(unsaved)
    setError('')
    if (unsaved.length) dialog.current?.showModal()
    else void save()
  }

  return (
    <>
      <button onClick={start} disabled={disabled} title={`Download ${name === undefined ? 'the stored rulesets' : 'this ruleset as saved'}, as YAML.`}>
        Export
      </button>
      <dialog ref={dialog} aria-labelledby={`export-${name ?? ''}`}>
        <h2 id={`export-${name ?? ''}`}>Export {name ?? 'library'}</h2>
        {changes.length > 0 && (
          <>
            <p className="muted">The file has the saved version. These unsaved edits are not in it:</p>
            <Diff changes={changes} />
          </>
        )}
        {error && <p className="error" role="alert">Export: {error}</p>}
        <div className="toolbar">
          <button className="primary" onClick={() => void save()}>Download saved</button>
          <span className="spacer" />
          <button onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </>
  )
}
