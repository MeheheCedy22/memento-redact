import { useEffect, useRef, useState } from 'react'
import AutoTextarea from './AutoTextarea'
import { errorText, type MapEntry, type PreviewResult, type Ruleset } from './api'
import { copyText } from './clipboard'
import { download } from './Export'
import { highlight, NumberedText, NumberedTextarea } from './Numbered'
import Restore from './Restore'
import { remember } from './restore'
import { debugReport, reasons, type Mark } from './debug'
import { nextSort, sortMap, type Sort, type SortKey } from './mapsort'
import { activeProfile, applySwitches, parseSwitches, switchesOf } from './rulesets'
import { savePairHeight, saveProfiles, saveReasons, savedPairHeight, savedProfiles, savedReasons } from './storage'
import { Count, hitKey, updateRule, updateSet } from './RulesEditor'

const example = `PS> Get-VM | Select Name, PowerState, @{N='IP';E={$_.Guest.IPAddress -join ', '}}

Name                    PowerState IP
----                    ---------- --
web01.prod.domain.tld   PoweredOn  10.20.30.41, fe80::250:56ff:fe9a:1b2c
db01.prod.domain.tld    PoweredOn  10.20.30.42
edge-gw.domain.tld      PoweredOn  192.168.1.1, 203.0.113.17
vpn.domain.tld          PoweredOn  198.51.100.7, 2001:db8:85a3::8a2e:370:7334

PS> Connect-VIServer vcenter.domain.tld -User admin@domain.tld -Password 'S3cr3t!'
JIRA_PASS=SVSIUIUFNOE890i0-x
Owner: jane.doe@domain.tld, +420 777 123 456
`

const entryKey = (entry: MapEntry) => entry.token + '\u0000' + entry.original
// select values of "New reason…", "Save switches as…" and "Import profile…"; a name cannot contain them
const newReason = '\u0000new'

// the sortable columns of the map table: key, header, what it means
const columns: [SortKey, string, string][] = [
  ['token', 'Placeholder', 'Placeholder'],
  ['original', 'Original', 'Original value'],
  ['rule', 'Rule', 'Rule that redacted it'],
  ['count', '#', 'Occurrences'],
]
const newProfile = '\u0000save'
const importProfile = '\u0000import'

type Props = {
  // the Redact page, or the Restore page (same layout, the text pair shows an LLM answer instead)
  mode: 'redact' | 'restore'
  // the map of the texts copied so far, and how to add the current one or start over
  conversation: MapEntry[]
  onCopied: () => void
  onNewConversation: () => void
  answer: string
  setAnswer: (answer: string) => void
  text: string
  setText: (text: string) => void
  result: PreviewResult | null
  upToDate: boolean
  previewError: string
  draft: Ruleset[]
  setDraft: (sets: Ruleset[]) => void
  hits: Map<string, number>
}

export default function Workspace({ mode, conversation, onCopied, onNewConversation, answer, setAnswer, text, setText, result, upToDate, previewError, draft, setDraft, hits }: Props) {
  const [copyNote, setCopyNote] = useState('')
  const [debug, setDebug] = useState(false)
  const [reported, setReported] = useState(new Map<string, Omit<Mark, 'entry'>>())
  const [missed, setMissed] = useState<string[]>([])
  const [sort, setSort] = useState<Sort>(null)
  const [reportNote, setReportNote] = useState('')
  const [ownReasons, setOwnReasons] = useState(savedReasons)
  const [profiles, setProfiles] = useState(savedProfiles)
  const active = activeProfile(draft, profiles)
  const outputRef = useRef<HTMLDivElement>(null)
  const profileFile = useRef<HTMLInputElement>(null)
  const pairRef = useRef<HTMLDivElement>(null)
  const jumps = useRef(new Map<string, number>())

  // The text boxes keep the height you dragged them to, also after a reload.
  useEffect(() => {
    const pair = pairRef.current
    if (!pair) return
    const saved = savedPairHeight()
    if (saved) pair.style.height = `${saved}px`
    const observer = new ResizeObserver(() => {
      if (pair.offsetHeight > 0) savePairHeight(pair.offsetHeight)
    })
    observer.observe(pair)
    return () => observer.disconnect()
  }, [])

  // Selecting redacted text and pressing Ctrl+C sends it out just like Copy. The browser sends the copy event
  // to the focused element or the body, not to the box with the selection, so the document listens.
  useEffect(() => {
    const copied = () => {
      const at = getSelection()?.anchorNode
      if (mode === 'redact' && upToDate && at && outputRef.current?.contains(at)) onCopied()
    }
    document.addEventListener('copy', copied)
    return () => document.removeEventListener('copy', copied)
  })

  // Scrolls the text pair to the next occurrence of token in the redacted text and outlines it.
  function jumpTo(token: string) {
    const marks = [...(outputRef.current?.querySelectorAll('mark') ?? [])].filter((m) => m.dataset.token === token)
    if (marks.length === 0) return
    const i = ((jumps.current.get(token) ?? -1) + 1) % marks.length
    jumps.current.set(token, i)
    outputRef.current?.querySelector('mark.current')?.classList.remove('current')
    marks[i].classList.add('current')
    marks[i].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const replacements = result?.map.reduce((sum, entry) => sum + entry.count, 0) ?? 0
  // values redacted elsewhere but still in the text, as one line: "hunter2", "acme" 2×
  const leaks = result?.leaks?.map((l) => `"${l.value}"${l.count > 1 ? ` ${l.count}×` : ''}`).join(', ')
  // Restore and its map use every value of the conversation, plus the current text's
  const known = remember(conversation, result?.map ?? [])
  const shown = mode === 'restore' ? known : (result?.map ?? [])

  const marks: Mark[] = (result?.map ?? []).flatMap((entry) => {
    const marked = reported.get(entryKey(entry))
    return marked ? [{ entry, ...marked }] : []
  })
  const report = marks.length || missed.length ? debugReport(result?.redacted ?? '', result?.map ?? [], marks, missed, draft) : ''

  function mark(entry: MapEntry, reason: string, note = reported.get(entryKey(entry))?.note) {
    const next = new Map(reported)
    if (reason) next.set(entryKey(entry), { reason, note })
    else next.delete(entryKey(entry))
    setReported(next)
  }

  // Asks for a name, saves it as the user's own reason and marks entry with it.
  function addReason(entry: MapEntry) {
    const name = prompt('Name of the new reason')?.trim()
    if (!name) return
    if (!reasons.has(name) && !ownReasons.includes(name)) {
      setOwnReasons([...ownReasons, name])
      saveReasons([...ownReasons, name])
    }
    mark(entry, name)
  }

  function forgetReason(name: string) {
    const next = ownReasons.filter((r) => r !== name)
    setOwnReasons(next)
    saveReasons(next)
  }

  // Applies a saved profile to the switches, saves the current switches under a name, or imports a profile file.
  function pickProfile(value: string) {
    if (value === importProfile) {
      profileFile.current?.click()
      return
    }
    if (value !== newProfile) {
      const profile = profiles.find((p) => p.name === value)
      if (profile) setDraft(applySwitches(draft, profile.switches))
      return
    }
    const name = prompt('Name of the profile', active)?.trim()
    if (!name) return
    const next = [...profiles.filter((p) => p.name !== name), { name, switches: switchesOf(draft) }]
    setProfiles(next)
    saveProfiles(next)
  }

  async function readProfile(file: File) {
    try {
      const switches = parseSwitches(await file.text())
      const name = prompt('Name of the profile', file.name.replace(/\.json$/i, ''))?.trim()
      if (!name || (profiles.some((p) => p.name === name) && !confirm(`Replace the profile ${name}?`))) return
      const next = [...profiles.filter((p) => p.name !== name), { name, switches }]
      setProfiles(next)
      saveProfiles(next)
    } catch (e) {
      alert(`Import: ${errorText(e)}`)
    }
  }

  // the file `memento-redact-cli --profile` reads, formatted as `rules profile` prints it
  const exportProfile = () => {
    const profile = profiles.find((p) => p.name === active)
    if (profile) download(JSON.stringify(profile.switches, null, 2) + '\n', `${profile.name}.json`)
  }

  function deleteProfile() {
    const next = profiles.filter((p) => p.name !== active)
    setProfiles(next)
    saveProfiles(next)
  }

  // Adds the text selected in the redacted output as a false negative.
  function addSelection() {
    const selection = getSelection()
    const picked = selection?.toString().trim() ?? ''
    if (!picked || !selection?.anchorNode || !outputRef.current?.contains(selection.anchorNode)) {
      setReportNote('Select text in Redacted first.')
      return
    }
    setMissed([...missed, picked])
    setReportNote('')
  }

  return (
    <main className="workspace">
      {/* outside the scroll area, so it stays in view and the two columns stay aligned */}
      {mode === 'redact' && previewError && <p className="error notice" role="alert">Not redacted: {previewError}</p>}
      {mode === 'redact' && !previewError && leaks && <p className="error notice" role="alert">Not redacted everywhere: {leaks}. Outlined in the text.</p>}
      {/* one scroll area for both columns, so long texts stay side by side; its height changes only by dragging the corner */}
      <div className="pair" ref={pairRef}>
        {mode === 'restore' ? (
          <Restore answer={answer} setAnswer={setAnswer} map={known} outputRef={outputRef} />
        ) : (
          <>
            <section>
              <div className="section-head">
                <h2>Original</h2>
                <button onClick={() => setText(example)} title="Replace the text with an example.">Example</button>
                <button onClick={() => setText('')} title="Clear the text.">Clear</button>
              </div>
              <NumberedTextarea
                className="mono"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste text here. It is redacted as you type and never stored."
                spellCheck={false}
                aria-label="Original text"
              />
            </section>

            <section>
              <div className="section-head">
                <h2>Redacted</h2>
                <span className="muted" title="Replacements made in the current text.">
                  {previewError ? '' : upToDate ? `${replacements} replaced` : 'updating…'}
                </span>
                {copyNote && <span className="note">{copyNote}</span>}
                <button
                  className="primary"
                  onClick={async () => {
                    if (!result) return
                    if (leaks && !confirm(`Still in the redacted text: ${leaks}.\n\nCopy anyway?`)) return
                    if (await copyText(result.redacted, setCopyNote)) onCopied()
                  }}
                  disabled={!upToDate || !result?.redacted}
                  title="Copy the redacted text. Disabled while it is out of date or a rule has an error. Asks first if a redacted value is still in the text."
                >
                  Copy
                </button>
              </div>
              <div ref={outputRef} className={`output mono ${upToDate ? '' : 'stale'}`} aria-label="Redacted text" aria-live="polite">
                {result?.redacted ? <NumberedText parts={highlight(result.redacted, result.map, result.leaks)} /> : <span className="muted">The redacted text appears here.</span>}
              </div>
            </section>
          </>
        )}
      </div>

      <div className="below">
        <section>
          <div className="section-head">
            <h2>Rulesets</h2>
            <select value={active} onChange={(e) => pickProfile(e.target.value)} aria-label="Profile" title="A profile is a saved set of on/off switches. Pick one to apply it; Save keeps it for the CLI too.">
              <option value="">{profiles.length ? 'Profile…' : 'No profiles'}</option>
              {profiles.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
              <option value={newProfile}>Save switches as…</option>
              <option value={importProfile}>Import profile…</option>
            </select>
            <input
              ref={profileFile}
              type="file"
              accept=".json"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) await readProfile(file)
              }}
            />
            {active && (
              <button onClick={exportProfile} title="Download this profile as a JSON file. The CLI's --profile reads it.">
                Export
              </button>
            )}
            {active && (
              <button className="danger" onClick={deleteProfile} aria-label={`Delete profile ${active}`} title="Delete this profile. The switches stay as they are.">
                ✕
              </button>
            )}
          </div>
          <div className="scroll">
            {draft.map((set, i) => (
              <fieldset key={i} className={set.enabled ? '' : 'off'}>
                <legend>
                  <label title={set.description}>
                    <input type="checkbox" checked={set.enabled} onChange={(e) => setDraft(updateSet(draft, i, { enabled: e.target.checked }))} />
                    {set.name}
                  </label>
                  <Count n={hits.get(hitKey(set.name))} />
                </legend>
                {set.rules.map((rule, k) => (
                  <label key={k} title={rule.description}>
                    <input type="checkbox" checked={rule.enabled} onChange={(e) => setDraft(updateRule(draft, i, k, { enabled: e.target.checked }))} />
                    {rule.name}
                    <Count n={hits.get(hitKey(set.name, rule.name))} />
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </section>

        <section>
          <div className="section-head">
            <h2>Map</h2>
            {conversation.length > 0 && (
              <span className="muted" title="Values of the texts you copied keep their placeholders in the next text, and Restore knows them.">
                {conversation.length} in conversation
              </span>
            )}
            <button onClick={onNewConversation} disabled={!conversation.length} title="Forget the copied texts' values: numbering starts from 1 again.">
              New conversation
            </button>
            {mode === 'redact' && (
              <button onClick={() => setDebug(!debug)} aria-pressed={debug} title="Mark wrong redactions and copy a report about them.">
                Debug
              </button>
            )}
          </div>
          <details className="help">
            <summary>What is a conversation?</summary>
            <ul>
              <li>Copying the redacted text (<b>Copy</b> or Ctrl+C) adds its values to the conversation.</li>
              <li>In the next text you paste, the same values get the same placeholders, and new ones continue the numbering: after <code>[HOST_5]</code> comes <code>[HOST_6]</code>.</li>
              <li><b>Restore</b> knows every value of the conversation, so the LLM's answer can mention any text you copied.</li>
              <li><b>New conversation</b> starts from 1 again. The conversation is kept only in this tab; reloading ends it.</li>
            </ul>
          </details>
          {shown.length ? (
            <div className="scroll">
              <table className="map">
                <thead>
                  <tr>
                    {columns.map(([key, label, meaning]) => (
                      <th key={key} aria-sort={sort?.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                        <button className="link sort" onClick={() => setSort(nextSort(sort, key))} title={`${meaning}. Click to sort, again to reverse, a third time for the order of appearance.`}>
                          {label}
                          {sort?.key === key && (sort.desc ? ' ▼' : ' ▲')}
                        </button>
                      </th>
                    ))}
                    {debug && mode === 'redact' && <th>Report</th>}
                  </tr>
                </thead>
                <tbody>
                  {sortMap(shown, sort).map((entry) => (
                    <tr key={entryKey(entry)}>
                      <td>
                        <button className="link mono" onClick={() => jumpTo(entry.token)} title="Show in the text. Click again for the next occurrence.">
                          {entry.token}
                        </button>
                      </td>
                      <td className="mono">{entry.original}</td>
                      <td>{entry.ruleset} › {entry.rule}</td>
                      <td>{entry.count}</td>
                      {debug && mode === 'redact' && (
                        <td>
                          <select
                            value={reported.get(entryKey(entry))?.reason ?? ''}
                            onChange={(e) => (e.target.value === newReason ? addReason(entry) : mark(entry, e.target.value))}
                            aria-label={`Report ${entry.token}`}
                          >
                            <option value="">—</option>
                            {[...reasons].map(([reason, meaning]) => (
                              <option key={reason} value={reason} title={meaning}>
                                {reason}
                              </option>
                            ))}
                            {ownReasons.length > 0 && (
                              <optgroup label="Your reasons">
                                {ownReasons.map((reason) => (
                                  <option key={reason} value={reason}>
                                    {reason}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <option value={newReason}>New reason…</option>
                          </select>
                          {reported.has(entryKey(entry)) && (
                            <AutoTextarea
                              rows={1}
                              value={reported.get(entryKey(entry))?.note ?? ''}
                              onChange={(e) => mark(entry, reported.get(entryKey(entry))?.reason ?? '', e.target.value.replace(/\r?\n/g, ' '))}
                              placeholder="Description (optional)"
                              aria-label={`Description for ${entry.token}`}
                            />
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">Each placeholder and the value it replaced.</p>
          )}
          {debug && mode === 'redact' && (
            <div className="debug">
              <div className="section-head">
                <span className="muted spacer">Pick a reason next to a wrong placeholder, or select missed text in Redacted.</span>
                {reportNote && <span className="note">{reportNote}</span>}
                {/* mousedown would clear the selection before the click reads it */}
                <button onMouseDown={(e) => e.preventDefault()} onClick={addSelection} title="Report the text selected in Redacted as not redacted.">
                  Add selection
                </button>
                <button
                  onClick={() => {
                    setReported(new Map())
                    setMissed([])
                    setReportNote('')
                  }}
                  disabled={!report}
                >
                  Clear report
                </button>
                <button className="primary" onClick={() => copyText(report, setReportNote)} disabled={!report}>
                  Copy report
                </button>
              </div>
              {ownReasons.length > 0 && (
                <p className="muted">
                  Your reasons:{' '}
                  {ownReasons.map((reason) => (
                    <button key={reason} className="chip" onClick={() => forgetReason(reason)} aria-label={`Remove reason ${reason}`} title="Remove this reason">
                      {reason} ✕
                    </button>
                  ))}
                </p>
              )}
              {report && (
                <>
                  <AutoTextarea className="mono" rows={1} value={report} readOnly aria-label="Debug report" />
                  <p className="muted">It contains the values you marked and the rules' regexes. Read it before you send it.</p>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
