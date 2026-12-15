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
        {demo && (
          // a new tab: leaving the page would lose the text, which lives only in memory
          <>
            <a className="ext" href="https://github.com/MeheheCedy22/memento-redact" target="_blank" rel="noopener noreferrer" title="Source code on GitHub">
              <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
              </svg>
              GitHub
            </a>
            <a className="ext" href="https://cederle.com/" target="_blank" rel="noopener noreferrer" title="The author's website">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
                <circle cx="8" cy="8" r="6.5" />
                <ellipse cx="8" cy="8" rx="2.8" ry="6.5" />
                <path d="M1.5 8h13" />
              </svg>
              cederle.com
            </a>
          </>
        )}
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
