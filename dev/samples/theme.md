# Theme sample

Compact fixture for `tie-dev themeshot`: body text with *emphasis*, **strong**, ~~strike~~, `inline code` and a [link](https://example.com).

- Item with `code`, then a nested one:
  1. Nested ordered
- [x] Done task
- [ ] Open task

> A blockquote: secondary text, set apart.

| Role | Token | Note |
|:-----|:-----:|-----:|
| Text | `--text` | 4.5:1 |
| Muted | `--muted` | hints |

## Code

```ts
// Parse a duration like "1h30m" into seconds.
import { readFileSync } from 'node:fs'
type Unit = 'h' | 'm' | 's'
const SECONDS: Record<Unit, number> = { h: 3600, m: 60, s: 1 }, RE = /(\d+(?:\.\d+)?)([hms])/g
export class Parser<T> implements Iterable<T> {
  constructor(readonly limit = 0x7f, public strict: boolean = true) {}
  /** Seconds in `text`, or null. */
  parse(text: string): number | null {
    let total = 0
    for (const [, n, u] of text.matchAll(RE)) total += parseFloat(n) * SECONDS[u as Unit]
    if (this.strict && total > 1e6) throw new Error(`too long: ${text}\n`)
    return total || null
  }
}
```

###### Heading six (muted)

Footnote reference[^1].

[^1]: Footnote text, in the secondary color.
