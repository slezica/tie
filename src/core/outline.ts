// Outline geometry for the block font (core/blockfont.ts): rectangle unions, convex clipping,
// quadratic arcs. y up. Every glyph is emitted as non-overlapping contours: overlapping contours
// render brighter on shared antialiased edges (CoreText), so pieces are merged, never stacked.
import type { Contour, Pt } from './sfnt'

export type Rect = [number, number, number, number] // xmin, ymin, xmax, ymax

const key = (x: number, y: number) => `${x},${y}`

// Union of rectangles (integer coordinates) as outlines: clockwise outer contours, counter-clockwise
// holes, no collinear points. Squares touching at a corner stay separate loops.
export function unionRects(input: Rect[]): Contour[] {
  const rs = input.filter((r) => r[2] > r[0] && r[3] > r[1])
  if (!rs.length) return []
  const xs = [...new Set(rs.flatMap((r) => [r[0], r[2]]))].sort((a, b) => a - b)
  const ys = [...new Set(rs.flatMap((r) => [r[1], r[3]]))].sort((a, b) => a - b)
  const xi = new Map(xs.map((x, i) => [x, i]))
  const yi = new Map(ys.map((y, i) => [y, i]))
  const nx = xs.length - 1
  const ny = ys.length - 1
  const grid = new Uint8Array(nx * ny)
  for (const r of rs) for (let i = xi.get(r[0])!; i < xi.get(r[2])!; i++) for (let j = yi.get(r[1])!; j < yi.get(r[3])!; j++) grid[i * ny + j] = 1
  const fill = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && grid[i * ny + j] === 1
  // Boundary edges in grid indices, interior on the right (clockwise, y up).
  const edges: [number, number, number, number][] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      if (!fill(i, j)) continue
      if (!fill(i - 1, j)) edges.push([i, j, i, j + 1])
      if (!fill(i, j + 1)) edges.push([i, j + 1, i + 1, j + 1])
      if (!fill(i + 1, j)) edges.push([i + 1, j + 1, i + 1, j])
      if (!fill(i, j - 1)) edges.push([i + 1, j, i, j])
    }
  const from = new Map<string, number[]>()
  edges.forEach((e, k) => {
    const s = key(e[0], e[1])
    from.set(s, [...(from.get(s) ?? []), k])
  })
  const used = new Uint8Array(edges.length)
  const dir = (e: number[]) => [Math.sign(e[2] - e[0]), Math.sign(e[3] - e[1])]
  const out: Contour[] = []
  for (let s = 0; s < edges.length; s++) {
    if (used[s]) continue
    const loop: [number, number][] = []
    let k = s
    while (!used[k]) {
      used[k] = 1
      const e = edges[k]
      loop.push([e[0], e[1]])
      const next = (from.get(key(e[2], e[3])) ?? []).filter((f) => !used[f])
      if (!next.length) break
      // Right turn first (separates squares touching at a corner), then straight, then left.
      const [dx, dy] = dir(e)
      const rank = (f: number) => {
        const [fx, fy] = dir(edges[f])
        const cross = dx * fy - dy * fx
        return cross < 0 ? 0 : cross === 0 ? 1 : 2
      }
      next.sort((a, b) => rank(a) - rank(b))
      k = next[0]
    }
    out.push(simplify(loop.map(([i, j]) => ({ x: xs[i], y: ys[j] }))))
  }
  return out
}

// Drop repeated and collinear on-curve points (straight polygons only).
export function simplify(c: Pt[]): Pt[] {
  let pts = c.filter((p, i) => {
    const q = c[(i + 1) % c.length]
    return !(p.x === q.x && p.y === q.y)
  })
  let changed = true
  while (changed && pts.length > 3) {
    changed = false
    const keep = pts.filter((p, i) => {
      const a = pts[(i + pts.length - 1) % pts.length]
      const b = pts[(i + 1) % pts.length]
      return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) !== 0
    })
    if (keep.length !== pts.length) (pts = keep), (changed = true)
  }
  return pts
}

// Signed area of the control polygon (positive: counter-clockwise, y up).
export function area(c: Pt[]): number {
  let s = 0
  for (let i = 0; i < c.length; i++) {
    const p = c[i]
    const q = c[(i + 1) % c.length]
    s += p.x * q.y - q.x * p.y
  }
  return s / 2
}

export const clockwise = (c: Pt[]): Pt[] => (area(c) > 0 ? [...c].reverse() : c)

// Convex polygon clipped to the half plane a·x + b·y + c >= 0 (Sutherland–Hodgman).
export function clipHalf(poly: Pt[], a: number, b: number, c: number): Pt[] {
  const out: Pt[] = []
  const f = (p: Pt) => a * p.x + b * p.y + c
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    const fp = f(p)
    const fq = f(q)
    if (fp >= 0) out.push(p)
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq)
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
    }
  }
  return out
}

export const clipRect = (poly: Pt[], r: Rect): Pt[] => [[1, 0, -r[0]], [-1, 0, r[2]], [0, 1, -r[1]], [0, -1, r[3]]].reduce((p, [a, b, c]) => clipHalf(p, a, b, c), poly)

// A straight stroke of thickness t from p to q, as a clockwise rectangle (ends square, at p and q).
export function band(p: Pt, q: Pt, t: number): Pt[] {
  const len = Math.hypot(q.x - p.x, q.y - p.y)
  const nx = (-(q.y - p.y) / len) * (t / 2)
  const ny = ((q.x - p.x) / len) * (t / 2)
  return clockwise([
    { x: p.x + nx, y: p.y + ny },
    { x: q.x + nx, y: q.y + ny },
    { x: q.x - nx, y: q.y - ny },
    { x: p.x - nx, y: p.y - ny },
  ])
}

// Merge polygon b into a where an edge of b lies on an edge of a (opposite directions, both
// clockwise): one outline instead of two contours sharing an edge. Null if they share none.
export function splice(a: Pt[], b: Pt[], eps = 1e-6): Pt[] | null {
  const on = (p: Pt, s: Pt, e: Pt) => {
    const cross = (e.x - s.x) * (p.y - s.y) - (e.y - s.y) * (p.x - s.x)
    const len = Math.hypot(e.x - s.x, e.y - s.y)
    if (Math.abs(cross) / len > eps) return false
    const t = ((p.x - s.x) * (e.x - s.x) + (p.y - s.y) * (e.y - s.y)) / (len * len)
    return t >= -eps && t <= 1 + eps
  }
  for (let i = 0; i < a.length; i++) {
    const s = a[i]
    const e = a[(i + 1) % a.length]
    for (let j = 0; j < b.length; j++) {
      const p = b[j]
      const q = b[(j + 1) % b.length]
      if (!on(p, s, e) || !on(q, s, e)) continue
      // b runs p → q against a's s → e: after s comes q, then around b back to p, then e.
      const around = Array.from({ length: b.length }, (_, k) => b[(j + 1 + k) % b.length])
      return [...a.slice(0, i + 1), ...around, ...a.slice(i + 1)].filter((pt, k, arr) => {
        const nx = arr[(k + 1) % arr.length]
        return Math.hypot(pt.x - nx.x, pt.y - nx.y) > eps
      })
    }
  }
  return null
}

// Quadratic approximation of an ellipse arc from angle a0 to a1 (radians), n segments: on-curve
// points at both ends and between segments, one off-curve control point per segment.
export function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number): Pt[] {
  const out: Pt[] = []
  const step = (a1 - a0) / n
  const k = 1 / Math.cos(step / 2)
  for (let i = 0; i <= n; i++) {
    const a = a0 + step * i
    out.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) })
    if (i < n) {
      const m = a + step / 2
      out.push({ x: cx + rx * k * Math.cos(m), y: cy + ry * k * Math.sin(m), on: false })
    }
  }
  return out
}

// Integer font units; repeated points dropped (rounding can merge neighbours).
export function round(c: Pt[]): Pt[] {
  const r = c.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), ...(p.on === false ? { on: false } : {}) }))
  return r.filter((p, i) => {
    const q = r[(i + 1) % r.length]
    return !(p.x === q.x && p.y === q.y && (p.on === false) === (q.on === false))
  })
}
