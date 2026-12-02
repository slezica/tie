// Inline rename: a title element (tile title, tab title) becomes the field itself, so it sizes with
// its text inside the element's own CSS limits (INPUT.md "Rename").
import { refocus } from './ops'

export const editing = (el: Element | null | undefined) => !!el?.classList.contains('editing')

// `value`: the text to start from, selected. Enter / focus leaving (accepted): `apply(text)` if it
// changed (whitespace collapsed; empty → null = automatic), else `keep()` (the owner puts back the
// title as the edit began: an accepted edit wins over changes made meanwhile). Escape: nothing. `input`: after each edit (the
// element may have resized); `done`: always, last (the owner writes the title back).
export function editInline(el: HTMLElement, value: string, apply: (v: string | null) => void, o: { keep?: () => void; input?: () => void; done?: () => void } = {}) {
  if (editing(el)) return
  el.classList.add('editing')
  el.contentEditable = 'plaintext-only'
  el.spellcheck = false
  el.textContent = value
  let over = false
  const finish = (commit: boolean, keys: boolean) => {
    if (over) return
    over = true
    const v = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    el.removeEventListener('keydown', onKey)
    el.removeEventListener('blur', onBlur)
    el.removeEventListener('input', onInput)
    el.classList.remove('editing')
    el.removeAttribute('contenteditable')
    el.scrollLeft = 0
    if (commit && v !== value) apply(v || null)
    else if (commit) o.keep?.()
    o.done?.()
    if (keys) refocus()
    else if (document.activeElement === el) el.blur()
  }
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.isComposing) return
    // Both consumed: the tile focused next never gets the key (a terminal would run Enter).
    if (e.key === 'Enter') e.preventDefault(), finish(true, true)
    else if (e.key === 'Escape') e.preventDefault(), finish(false, true)
  }
  const onBlur = () => finish(true, false)
  const onInput = () => o.input?.()
  el.addEventListener('keydown', onKey)
  el.addEventListener('blur', onBlur)
  el.addEventListener('input', onInput)
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  o.input?.()
}
