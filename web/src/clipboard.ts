// Plain HTTP (a tailnet address, for example) has no navigator.clipboard, but the old copy command works from a click.
function copyCommand(value: string): boolean {
  const focused = document.activeElement
  const box = document.createElement('textarea')
  box.value = value
  box.style.position = 'fixed'
  box.style.opacity = '0'
  document.body.append(box)
  box.select()
  const copied = document.execCommand('copy')
  box.remove()
  if (focused instanceof HTMLElement) focused.focus()
  return copied
}

// Copies value and reports the outcome through setNote; on failure the clipboard keeps its old content.
// It returns whether the copy worked.
export async function copyText(value: string, setNote: (note: string) => void): Promise<boolean> {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(value)
    else if (!copyCommand(value)) throw new Error('copy command refused')
  } catch {
    // the clipboard still holds what was copied before, often the unredacted original
    setNote('Copy failed. Select the text and press Ctrl+C.')
    return false
  }
  setNote('Copied')
  setTimeout(() => setNote(''), 2000)
  return true
}
