import { useEffect, useMemo, useState } from 'react'
import { api, demo, errorText, type MapEntry, type PreviewResult, type Ruleset } from './api'
import Library from './Library'
import { remember } from './restore'
import RulesEditor, { hitKey } from './RulesEditor'
import { currentTheme, setTheme, type Theme } from './theme'
import Workspace from './Workspace'

type Page = 'redact' | 'restore' | 'rules' | 'library'
const pageFromHash = (): Page =>
  location.hash === '#/rules' ? 'rules' : location.hash === '#/library' ? 'library' : location.hash === '#/restore' ? 'restore' : 'redact'

function App() {
  const [page, setPage] = useState(pageFromHash)
  const [theme, setThemeState] = useState<Theme>(currentTheme)
  const [saved, setSaved] = useState<Ruleset[] | null>(null)
  const [draft, setDraft] = useState<Ruleset[]>([])
  const [defaults, setDefaults] = useState<Ruleset[]>([])
  // Input text lives only in memory: it is exactly the data this tool must not leave lying around.
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState('')
  // The map of every text copied out so far: later texts keep these placeholders. Memory only, like the text.
  const [conversation, setConversation] = useState<MapEntry[]>([])
  const [result, setResult] = useState<(PreviewResult & { input: string; rules: Ruleset[] }) | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  // '' and false count as a missing field, so typing into a field and clearing it again is no change
  const unset = (_: string, value: unknown) => (value === '' || value === false ? undefined : value)
  const dirty = saved !== null && JSON.stringify(saved, unset) !== JSON.stringify(draft, unset)
  const upToDate = !previewError && result !== null && result.input === text && result.rules === draft

  useEffect(() => {
    const onHash = () => setPage(pageFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    void run(async () => {
      const [sets, presets] = await Promise.all([api.rulesets(), api.defaults()])
      setDefaults(presets)
      adopt(sets, '')
    })
  }, [])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Live preview with the draft rules, so edits are visible before they are saved.
  useEffect(() => {
    if (saved === null) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api
        .preview(text, draft, conversation, controller.signal)
        .then((res) => {
          setResult({ ...res, input: text, rules: draft })
          setPreviewError('')
        })
        .catch((error) => {
          if (!controller.signal.aborted) setPreviewError(errorText(error))
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [text, draft, saved, conversation])

  const hits = useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of result?.map ?? []) {
      for (const key of [hitKey(entry.ruleset), hitKey(entry.ruleset, entry.rule)]) {
        counts.set(key, (counts.get(key) ?? 0) + entry.count)
      }
    }
    return counts
  }, [result])

  // rule warnings from the last preview, by rule and by ruleset
  const warnings = useMemo(() => {
    const byKey = new Map<string, string[]>()
    for (const w of result?.warnings ?? []) {
      for (const key of [hitKey(w.ruleset), hitKey(w.ruleset, w.rule)]) byKey.set(key, [...(byKey.get(key) ?? []), w.message])
    }
    return byKey
  }, [result])

  function adopt(sets: Ruleset[], message: string) {
    setSaved(sets)
    setDraft(sets)
    setStatus(message ? { kind: 'ok', text: message } : null)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      setStatus({ kind: 'error', text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  // Changes the stored rules at once, starting from what the server has now: another device may have changed them.
  // Unsaved edits on this page stay unsaved.
  const store = (change: (sets: Ruleset[]) => Ruleset[]) =>
    run(async () => {
      const next = await api.save(change(await api.rulesets()))
      setDraft(dirty ? change(draft) : next)
      setSaved(next)
      setStatus({ kind: 'ok', text: 'Saved.' })
    })

  const save = () => run(async () => adopt(await api.save(draft), 'Saved.'))
  const discard = () => saved && adopt(saved, 'Changes discarded.')
  const reset = () => {
    if (confirm('Replace all rules, including your own, with the factory presets?\n\nExport first if you want a copy.')) {
      void run(async () => adopt(await api.reset(), 'Factory presets restored.'))
    }
  }
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  return (
    <>
      <header className="topbar">
        <strong className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          memento-redact
        </strong>
        {demo && <span className="muted" title="Redaction runs in your browser. Text and rules never leave it.">demo</span>}
        <nav>
          <a href="#/" aria-current={page === 'redact' ? 'page' : undefined}>Redact</a>
          <a href="#/restore" aria-current={page === 'restore' ? 'page' : undefined} title="Put the real values back into an LLM's answer.">Restore</a>
          <a href="#/rules" aria-current={page === 'rules' ? 'page' : undefined}>Rules</a>
          <a href="#/library" aria-current={page === 'library' ? 'page' : undefined} title="Store rulesets and choose which ones apply.">Library</a>
        </nav>
        <span className="spacer" />
        {status && (
          <span className={status.kind === 'error' ? 'error-text' : 'note'} role={status.kind === 'error' ? 'alert' : 'status'}>
            {status.text}
          </span>
        )}
        {dirty && (
          <>
            <span className="muted" title="Edits are used in the preview but not stored yet.">Unsaved changes</span>
            <button className="primary" onClick={save} disabled={busy} title="Store the rules on the server. The CLI uses saved rules.">Save</button>
            <button onClick={discard} disabled={busy} title="Go back to the last saved rules.">Discard</button>
          </>
        )}
        {demo && <a href="https://cederle.com/">cederle.com</a>}
        <button onClick={toggleTheme} title="Switch between light and dark mode.">{theme === 'dark' ? 'Light' : 'Dark'}</button>
      </header>

      {page === 'library' ? (
        <Library sets={saved ?? []} draft={draft} busy={busy} onStore={store} />
      ) : page !== 'rules' ? (
        <Workspace
          mode={page}
          conversation={conversation}
          onCopied={() => result && setConversation((c) => remember(c, result.map))}
          onNewConversation={() => setConversation([])}
          answer={answer}
          setAnswer={setAnswer}
          text={text}
          setText={setText}
          result={result}
          upToDate={upToDate}
          previewError={previewError}
          draft={draft}
          setDraft={setDraft}
          hits={hits}
        />
      ) : (
        <RulesEditor
          draft={draft}
          saved={saved ?? []}
          setDraft={setDraft}
          defaults={defaults}
          hits={hits}
          warnings={warnings}
          error={previewError}
          busy={busy}
          onReset={reset}
        />
      )}
    </>
  )
}

export default App
