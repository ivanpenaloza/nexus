// Turns a diagram (plain data: groups, nodes, edges) into SVG. Used by build.mjs and by the page.
// The architecture looks like AWS Infrastructure Composer (before, Application Composer): a white
// canvas with dots, cards with a port on each side, and lines with round corners between ports.
export const INK = '#161616'
const SOFT = '#55554f'
const PAPER = '#ffffff'
const FILL = '#f1f1ed'
const LINE = '#4d4d48'
const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif"
const PLACES = {
  computer: ['#f1f1ed', '#7d7d76'], server: ['#fdeedd', '#ed7100'],
  managed: ['#f8e3f9', '#c925d1'], eks: ['#e9defd', '#8c4fff'],
  s3: ['#ebf3d7', '#7aa116'], stop: ['#fbe3e6', '#dd344c'],
}
const GROUPS = {
  cloud: ['#242f3e', '', 'g_cloud'], region: ['#00a4a6', '6 4', 'g_region'],
  vpc: ['#8c4fff', '', 'g_vpc'], ec2: ['#ed7100', '', 'g_ec2'], zone: ['#147eba', '7 5', ''],
  eks: ['#ed7100', '', 'eks'], plain: [LINE, '', ''], soft: ['#55554f', '3 4', ''], lane: ['#55554f', '', ''],
}

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

export function wrap(text, width, size) {
  const most = Math.max(4, Math.floor(width / (size * 0.53)))
  return String(text ?? '').split('\n').flatMap((line) => {
    const rows = ['']
    for (const word of line.split(' ')) {
      const last = rows[rows.length - 1]
      if (last && (last + ' ' + word).length > most) rows.push(word)
      else rows[rows.length - 1] = last ? last + ' ' + word : word
    }
    return rows
  }).filter(Boolean)
}

const text = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" font-size="${o.size ?? 13}" font-weight="${o.bold ? 650 : 400}" text-anchor="${o.at ?? 'middle'}" fill="${o.fill ?? INK}"${o.halo ? ` stroke="${PAPER}" stroke-width="5" stroke-linejoin="round" paint-order="stroke"` : ''}${o.under ? ' text-decoration="underline"' : ''}>${esc(s)}</text>`

const icon = (name, x, y, size) => `<use href="#aws-${name}" x="${x}" y="${y}" width="${size}" height="${size}"/>`

function chip(n) {
  if (!n.st) return ''
  const w = n.st.length * 7 + 12
  const x = n.k === 'card' ? n.x + n.w - w - 10 : n.x + n.w - w + 5
  const y = n.y - 9
  const loud = n.st === 'new'
  return `<rect x="${x}" y="${y}" width="${w}" height="18" rx="9" fill="${loud ? '#0972d3' : '#5f6b7a'}"/>` +
    text(x + w / 2, y + 13, n.st, { size: 12, fill: '#ffffff' })
}

/** Title and subtitle, centred in a box. */
function words(n, o = {}) {
  const pad = o.pad ?? 16
  const size = n.size ?? 14.5
  const a = wrap(n.t, n.w - pad, size + (n.light ? 0 : 0.6))
  const b = wrap(n.s, n.w - pad, 12.5)
  let y = n.y + (o.top ?? 0) + (n.h - (o.top ?? 0) - a.length * (size + 3) - b.length * 15.5) / 2 + size - 1
  const cx = n.x + n.w / 2
  return a.map((s) => { const r = text(cx, y, s, { size, bold: !n.light, fill: n.ink }); y += size + 3; return r }).join('') +
    b.map((s) => { const r = text(cx, y - 0.5, s, { size: 12.5, fill: n.ink ?? SOFT }); y += 15.5; return r }).join('')
}

const dash = (n) => (n.st === 'later' || n.ghost ? ' stroke-dasharray="6 4"' : '')

const SHAPES = {
  card: (n) => {
    const name = wrap(n.t, n.w - 62, 15.6)
    const top = n.y + n.h / 2 - (name.length * 17) / 2
    return `<rect x="${n.x}" y="${n.y + 2}" width="${n.w}" height="${n.h}" rx="10" fill="#000716" opacity=".09"/>` +
      `<rect class="face" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" fill="#ffffff" stroke="#c6c6cd"${dash(n)}/>` +
      text(n.x + 14, top + 5, n.s, { size: 12, at: 'start', fill: '#5f6b7a' }) +
      name.map((s, i) => text(n.x + 14, top + 22 + i * 17, s, { size: 15, at: 'start', bold: 1, fill: '#000716' })).join('') +
      (n.icon === 'users' ? `<g color="#000716">${icon('users', n.x + n.w - 46, n.y + n.h / 2 - 17, 34)}</g>`
        : `<svg x="${n.x + n.w - 48}" y="${n.y + n.h / 2 - 18}" width="36" height="36" viewBox="0 0 36 36"><clipPath id="round-${n.id}"><rect width="36" height="36" rx="7"/></clipPath><g clip-path="url(#round-${n.id})">${icon(n.icon, 0, 0, 36)}</g></svg>`)
  },
  aws: (n) => {
    const rows = wrap(n.t, n.lw ?? 104, 13.5)
    const more = wrap(n.s, n.lw ?? 104, 12)
    const cx = n.x + n.w / 2
    const back = n.icon === 'users' ? `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${PAPER}"/>` : ''
    return back + `<g color="${INK}">` + icon(n.icon, n.x, n.y, n.w) + '</g>' +
      rows.map((s, i) => text(cx, n.y + n.h + 17 + i * 16, s, { size: 13.5, bold: 1, halo: 1 })).join('') +
      more.map((s, i) => text(cx, n.y + n.h + 17 + rows.length * 16 + i * 14.5 - 1, s, { size: 12, fill: SOFT, halo: 1 })).join('')
  },
  box: (n) => {
    const [fill, line] = PLACES[n.place] ?? [FILL, LINE]
    return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="5" fill="${fill}" stroke="${line}" stroke-width="1.3"${dash(n)}/>` + words(n)
  },
  comp: (n) => {
    const x = n.x + n.w - 24
    const y = n.y + 9
    return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${FILL}" stroke="${LINE}" stroke-width="1.3"${dash(n)}/>` +
      `<g fill="${PAPER}" stroke="${LINE}"><rect x="${x}" y="${y}" width="13" height="16"/><rect x="${x - 4}" y="${y + 3}" width="8" height="3.6"/><rect x="${x - 4}" y="${y + 9}" width="8" height="3.6"/></g>` +
      text(n.x + 10, n.y + 19, '«component»', { size: 12, at: 'start', fill: SOFT }) + words(n, { top: 16 })
  },
  port: (n) => {
    const cx = n.x + n.w / 2
    return `<circle cx="${cx}" cy="${n.y + n.h / 2}" r="${n.w / 2}" fill="${PAPER}" stroke="${LINE}" stroke-width="1.8"/>` +
      text(cx, n.y - 8, n.t, { size: 13.5, bold: 1, halo: 1 })
  },
  artifact: (n) => {
    const x = n.x + n.w - 21
    const y = n.y + 7
    return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${PAPER}" stroke="${LINE}" stroke-width="1.2"${dash(n)}/>` +
      `<path d="M${x} ${y}h8l5 5v11h-13zM${x + 8} ${y}v5h5" fill="none" stroke="${LINE}"/>` +
      text(n.x + 9, n.y + 17, `«${n.kind ?? 'artifact'}»`, { size: 12, at: 'start', fill: SOFT }) + words(n, { top: 14 })
  },
  actor: (n) => {
    const cx = n.x + n.w / 2
    const y = n.y
    return `<g fill="none" stroke="${INK}" stroke-width="1.8"><circle cx="${cx}" cy="${y + 9}" r="8"/><path d="M${cx} ${y + 17}v20M${cx - 15} ${y + 25}h30M${cx} ${y + 37}l-12 17M${cx} ${y + 37}l12 17"/></g>` +
      wrap(n.t, n.lw ?? 110, 13.5).map((s, i) => text(cx, y + 72 + i * 16, s, { size: 13.5, bold: 1 })).join('')
  },
  act: (n) => {
    const [fill, line] = PLACES[n.place] ?? [FILL, LINE]
    return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${Math.min(22, n.h / 2)}" fill="${fill}" stroke="${line}" stroke-width="1.3"/>` + words(n)
  },
  dec: (n) => `<path d="M${n.x + n.w / 2} ${n.y}L${n.x + n.w} ${n.y + n.h / 2}L${n.x + n.w / 2} ${n.y + n.h}L${n.x} ${n.y + n.h / 2}z" fill="${n.fill ?? PAPER}" stroke="${n.line ?? LINE}" stroke-width="1.4"/>` + words({ ...n, light: 1, size: n.size ?? 13 }, { pad: n.w * 0.36 }),
  // The shapes of a classic flowchart (ISO 5807): start and end, step, input or output, stored data.
  term: (n) => `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.h / 2}" fill="${n.bad ? '#fdf0f1' : '#0972d3'}" stroke="${n.bad ? '#dd344c' : '#0972d3'}" stroke-width="1.4"/>` + words({ ...n, light: n.bad, size: n.bad ? 13 : 16, ink: n.bad ? INK : PAPER }),
  proc: (n) => `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${PAPER}" stroke="${LINE}" stroke-width="1.4"/>` + words(n),
  io: (n) => `<path d="M${n.x + 20} ${n.y}H${n.x + n.w}L${n.x + n.w - 20} ${n.y + n.h}H${n.x}z" fill="#f1ecfb" stroke="#7d5bbf" stroke-width="1.4"/>` + words(n, { pad: 44 }),
  disk: (n) => { const [x, y, w, h] = [n.x, n.y, n.w, n.h]; return `<path d="M${x} ${y + 9}a${w / 2} 9 0 0 1 ${w} 0v${h - 18}a${w / 2} 9 0 0 1 ${-w} 0z" fill="#ebf3d7" stroke="#6b8f12" stroke-width="1.4"/><path d="M${x} ${y + 9}a${w / 2} 9 0 0 0 ${w} 0" fill="none" stroke="#6b8f12" stroke-width="1.4"/>` + words(n, { top: 14 }) },
  start: (n) => `<circle cx="${n.x + n.w / 2}" cy="${n.y + n.h / 2}" r="${n.w / 2}" fill="${INK}"/>`,
  end: (n) => `<circle cx="${n.x + n.w / 2}" cy="${n.y + n.h / 2}" r="${n.w / 2}" fill="${PAPER}" stroke="${INK}" stroke-width="1.6"/><circle cx="${n.x + n.w / 2}" cy="${n.y + n.h / 2}" r="${n.w / 2 - 5}" fill="${INK}"/>`,
  // UML "flow final": this way ends here, the rest goes on.
  stop: (n) => {
    const r = n.w / 2
    const cx = n.x + r
    const cy = n.y + r
    const d = r * 0.7
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${PAPER}" stroke="#dd344c" stroke-width="1.8"/><path d="M${cx - d} ${cy - d}l${2 * d} ${2 * d}M${cx + d} ${cy - d}l${-2 * d} ${2 * d}" stroke="#dd344c" stroke-width="1.8"/>` +
      wrap(n.t, n.lw ?? 92, 12.5).map((s, i) => text(cx, n.y + n.h + 15 + i * 14.5, s, { size: 12.5, halo: 1 })).join('')
  },
  life: (n) => `<path d="M${n.x + n.w / 2} ${n.y + n.hh}V${n.y + n.h}" stroke="${LINE}" stroke-dasharray="5 5"/><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.hh}" fill="${FILL}" stroke="${LINE}" stroke-width="1.3"/>` + words({ ...n, h: n.hh }),
  bar: (n) => `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${PAPER}" stroke="${LINE}"/>`,
  label: (n) => wrap(n.t, n.w, n.size ?? 14).map((s, i) => text(n.x, n.y + 14 + i * 17, s, { size: n.size ?? 14, at: 'start', bold: n.bold, fill: n.bold ? INK : SOFT })).join(''),
}

function group(g) {
  if (g.k === 'node3d') {
    const d = 12
    const { x, y, w, h } = g
    return `<path d="M${x} ${y}l${d} ${-d}h${w}v${h}l${-d} ${d}M${x + w} ${y}l${d} ${-d}" fill="${FILL}" stroke="${LINE}"${dash(g)}/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${g.inner ? FILL : PAPER}" stroke="${LINE}" stroke-width="1.3"${dash(g)}/>` +
      (g.icon ? icon(g.icon, x + 10, y + 9, 30) : '') +
      text(x + (g.icon ? 48 : 12), y + 19, `«${g.kind}»`, { size: 12, at: 'start', fill: SOFT }) +
      text(x + (g.icon ? 48 : 12), y + 36, g.t, { size: 14, at: 'start', bold: 1, under: 1 }) + chip(g)
  }
  if (g.k === 'frame') {
    const w = g.kind.length * 8 + 22
    return `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" fill="none" stroke="${LINE}" stroke-width="1.3"/><path d="M${g.x} ${g.y}h${w}v14l-8 8h${-(w - 8)}z" fill="${FILL}" stroke="${LINE}"/>` +
      text(g.x + 9, g.y + 16, g.kind, { size: 13, at: 'start', bold: 1 }) + text(g.x + w + 10, g.y + 16, g.t, { size: 13, at: 'start', halo: 1 })
  }
  if (g.k === 'area') return `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="12" fill="${g.fill ?? '#f4f6f8'}" fill-opacity=".72" stroke="${g.line ?? '#b6bec9'}" stroke-width="1.3"${g.dash ? ' stroke-dasharray="6 5"' : ''}/>` +
    (g.icon ? icon(g.icon, g.x + 10, g.y + 6, 20) : '') + text(g.x + (g.icon ? 38 : 14), g.y + 21, g.t, { size: 13.5, at: 'start', bold: 1, fill: g.ink ?? '#414d5c' })
  const [line, dashes, mark] = GROUPS[g.k]
  const fill = g.k === 'lane' && g.odd ? FILL : g.k === 'cloud' ? PAPER : 'none'
  return `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" fill="${fill}" stroke="${line}" stroke-width="1.4"${dashes ? ` stroke-dasharray="${dashes}"` : ''}/>` +
    (mark ? icon(mark, g.x, g.y, 26) : '') +
    text(g.x + (mark ? 34 : 10), g.y + 18, g.t, { size: g.k === 'lane' ? 15 : 13.5, at: 'start', bold: 1, fill: { region: '#007476', vpc: '#6a35d0', ec2: '#a34d00', eks: '#a34d00', zone: '#0f5f8c' }[g.k] ?? INK, halo: g.k !== 'lane' })
}

function side(n, s, o = 0) {
  const below = n.k === 'aws' ? 8 + 16 * wrap(n.t, n.lw ?? 104, 13.5).length + 14.5 * wrap(n.s, n.lw ?? 104, 12).length : n.k === 'actor' ? 24 : 0
  const slant = n.k === 'io' ? 10 : 0
  return { l: [n.x - (n.k === 'port' ? 4 : 0) + slant, n.y + n.h / 2 + o], r: [n.x + n.w - slant, n.y + n.h / 2 + o], t: [n.x + n.w / 2 + o, n.y], b: [n.x + n.w / 2 + o, n.y + n.h + below] }[s]
}

/** The corners of an edge. Straight when it can be, with right angles when it cannot. */
export function route(e, at) {
  if (e.p) return e.p
  const a = at.get(e.a)
  const b = at.get(e.b)
  if (!a || !b) throw new Error(`An edge joins something that is not there: ${e.a} > ${e.b}`)
  const [f, t] = e.d ?? (Math.abs(b.x + b.w / 2 - a.x - a.w / 2) > Math.abs(b.y + b.h / 2 - a.y - a.h / 2)
    ? (b.x > a.x ? 'rl' : 'lr') : b.y > a.y ? 'bt' : 'tb')
  const p = side(a, f, e.fo)
  const q = side(b, t, e.to)
  const flat = (s) => s === 'l' || s === 'r'
  if (e.via) return [p, ...e.via, q]
  if (flat(f) && flat(t)) {
    if (Math.abs(p[1] - q[1]) < 1) return [p, q]
    const m = e.m ?? (p[0] + q[0]) / 2
    return [p, [m, p[1]], [m, q[1]], q]
  }
  if (!flat(f) && !flat(t)) {
    if (Math.abs(p[0] - q[0]) < 1) return [p, q]
    const m = e.m ?? (p[1] + q[1]) / 2
    return [p, [p[0], m], [q[0], m], q]
  }
  return flat(f) ? [p, [q[0], p[1]], q] : [p, [p[0], q[1]], q]
}

/** The line of a connection, with round corners. */
export function round(p, r = 10) {
  let d = `M${p[0].join(' ')}`
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]]
    const near = (q) => { const long = Math.hypot(q[0] - b[0], q[1] - b[1]) || 1; const k = Math.min(r, long / 2) / long; return [b[0] + (q[0] - b[0]) * k, b[1] + (q[1] - b[1]) * k] }
    d += `L${near(a).join(' ')}Q${b.join(' ')} ${near(c).join(' ')}`
  }
  return d + `L${p[p.length - 1].join(' ')}`
}

/** The way from one part to another along connections that are drawn, or null when there is none. */
export function travel(d, from, to) {
  const all = new Map([...d.groups, ...d.nodes].map((n) => [n.id, n]))
  const holds = (g, n) => g !== n && g.x <= n.x && g.y <= n.y && g.x + g.w >= n.x + n.w && g.y + g.h >= n.y + n.h
  const same = (id) => new Set([id, ...d.groups.filter((g) => holds(g, all.get(id))).map((g) => g.id)])
  const [starts, ends] = [same(from), same(to)]
  const groups = new Set(d.groups.map((g) => g.id))
  let ways = [...starts].map((id) => ({ id, lines: [], seen: [id] }))
  for (let hops = 0; hops < 5; hops++) {
    const next = []
    for (const w of ways) {
      if (w.lines.length && groups.has(w.id)) continue
      for (const e of d.edges) {
        const other = e.a === w.id ? e.b : e.b === w.id ? e.a : null
        if (!other || w.seen.includes(other)) continue
        const p = route(e, all)
        next.push({ id: other, seen: [...w.seen, other], lines: [...w.lines, e.a === w.id ? p : [...p].reverse()] })
      }
    }
    const there = next.filter((w) => ends.has(w.id)).sort((a, b) => groups.has(a.id) - groups.has(b.id))
    if (there.length) return there[0].lines
    ways = next
  }
  return null
}

function edge(e, at, id) {
  const p = route(e, at)
  if (e.wire) {
    const [a, b] = [p[0], p[p.length - 1]]
    return [`<path d="${round(p)}" fill="none" stroke="#5f6b7a" stroke-width="1.7"/>`, `<g stroke="#5f6b7a" stroke-width="1.8"><circle cx="${a[0]}" cy="${a[1]}" r="5" fill="#ffffff"/><circle cx="${b[0]}" cy="${b[1]}" r="5" fill="#d5dbdb"/></g>`]
  }
  const mark = { none: '', socket: 'socket', open: 'open', real: 'real' }[e.end] ?? 'arrow'
  let line = `<path d="M${p.map((c) => c.join(' ')).join('L')}" fill="none" stroke="${e.c ?? LINE}" stroke-width="1.5"${e.dash ? ' stroke-dasharray="6 4"' : ''}${mark ? ` marker-end="url(#${id}-${mark})"` : ''}/>`
  if (!e.t) return [line, '']
  let best = 0
  let seg = [p[0], p[1]]
  for (let i = 1; i < p.length; i++) {
    const long = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
    if (long > best) { best = long; seg = [p[i - 1], p[i]] }
  }
  const flat = Math.abs(seg[0][1] - seg[1][1]) < 1
  const rows = String(e.t).split('\n')
  const x = e.lx ?? (seg[0][0] + seg[1][0]) / 2
  const y = e.ly ?? (seg[0][1] + seg[1][1]) / 2 + (flat ? -7 - (rows.length - 1) * 14 : 4 - (rows.length - 1) * 7)
  return [line, rows.map((s, i) => text(x, y + i * 14.5, s, { size: 12.5, halo: 1, at: e.at })).join('')]
}

/** A sequence is written as participants and messages, and drawn with the same shapes. */
export function sequence(d) {
  const gap = d.gap ?? 170
  const nodes = []
  const groups = []
  const edges = []
  const x = new Map(d.parts.map((p, i) => [p.id, d.left + i * gap]))
  let y = d.top + 92
  const open = []
  const steps = []
  for (const m of d.messages) {
    if (m.frame) { nodes.push({ k: 'label', id: `f${y}`, x: d.left + 14, y: y - 2, w: 600, h: 18, t: m.t, size: 13 }); open.push({ k: 'frame', kind: m.frame, t: '', x: d.left - 74, y: y - 4, w: (d.parts.length - 1) * gap + 148 }); y += 44; continue }
    if (m.close) { const g = open.pop(); g.h = y - g.y - 12; groups.push(g); y += 16; continue }
    if (m.other) { edges.push({ p: [[d.left - 74, y - 8], [d.left + (d.parts.length - 1) * gap + 74, y - 8]], dash: 1, end: 'none' }); nodes.push({ k: 'label', id: `o${y}`, x: d.left + 14, y: y - 4, w: 600, h: 18, t: m.other, size: 13 }); y += 38; continue }
    const a = x.get(m.a)
    const b = x.get(m.b)
    if (a === b) {
      edges.push({ p: [[a + 5, y], [a + 34, y], [a + 34, y + 20], [a + 7, y + 20]], t: m.t, lx: a + 42, ly: y + 14, at: 'start' })
      steps.push([m.a, y, y + 20]); y += 52
    } else {
      const s = b > a ? 1 : -1
      edges.push({ p: [[a + 5 * s, y], [b - 7 * s, y]], t: m.t, dash: m.back, end: m.back ? 'open' : 'arrow' })
      steps.push([m.a, y, y], [m.b, y, y]); y += 38 + (String(m.t).split('\n').length - 1) * 14
    }
    const next = d.messages[d.messages.indexOf(m) + 1]
    if (next?.t && String(next.t).includes('\n')) y += 14
  }
  const lifes = d.parts.map((p) => ({ k: 'life', ...p, x: x.get(p.id) - 68, y: d.top, w: 136, hh: 62, h: y - d.top }))
  const bars = d.parts.flatMap((p) => {
    const mine = steps.filter((s) => s[0] === p.id)
    if (!mine.length) return []
    const from = Math.min(...mine.map((s) => s[1])) - 6
    return [{ k: 'bar', id: `bar-${p.id}`, x: x.get(p.id) - 5, y: from, w: 10, h: Math.max(...mine.map((s) => s[2])) - from + 8 }]
  })
  return { ...d, w: d.left * 2 + (d.parts.length - 1) * gap, h: y + 24, groups, nodes: [...lifes, ...bars, ...nodes], edges }
}

export function symbols(icons, names) {
  return [...names].map((n) => `<symbol id="aws-${n}" viewBox="${icons[n].box}">${n === 'users' ? icons[n].body.replace(/#242F3E/gi, 'currentColor') : icons[n].body}</symbol>`).join('')
}

export function iconsOf(d) {
  return new Set([...d.nodes.map((n) => n.icon), ...(d.groups ?? []).flatMap((g) => [g.icon, GROUPS[g.k]?.[2]])].filter(Boolean))
}

/** The whole drawing. `defs` holds the icons when the file has to stand alone. */
export function svg(d, { id = 'd', defs = '' } = {}) {
  const at = new Map([...(d.groups ?? []).filter((g) => g.id), ...d.nodes].map((n) => [n.id, n]))
  const lines = d.edges.map((e) => edge(e, at, id))
  const head = (n, box, x, y, w, h, body) => `<marker id="${id}-${n}" viewBox="${box}" refX="${x}" refY="${y}" markerWidth="${w}" markerHeight="${h}" markerUnits="userSpaceOnUse" orient="auto-start-reverse">${body}</marker>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.w} ${d.h}" role="img" aria-label="${esc(d.title + '. ' + d.claim)}" font-family="${FONT}">` +
    `<defs>${defs}${head('arrow', '0 0 10 10', 9, 5, 10, 10, `<path d="M0 .8L10 5L0 9.2z" fill="${LINE}"/>`)}${head('open', '0 0 10 10', 9, 5, 10, 10, `<path d="M1 1L9 5L1 9" fill="none" stroke="${LINE}" stroke-width="1.5"/>`)}${head('real', '0 0 14 14', 13, 7, 14, 14, `<path d="M1 1L13 7L1 13z" fill="${PAPER}" stroke="${LINE}" stroke-width="1.4"/>`)}${head('socket', '0 0 14 28', 1, 14, 14, 28, `<path d="M13 2A12 12 0 0 0 13 26" fill="none" stroke="${LINE}" stroke-width="1.8"/>`)}</defs>` +
    (d.canvas ? `<defs><pattern id="${id}-dots" width="20" height="20" patternUnits="userSpaceOnUse"><rect x="9" y="9" width="2" height="2" fill="#d5d9de"/></pattern></defs>` : '') +
    `<rect class="ground" width="${d.w}" height="${d.h}" fill="${PAPER}"/>` + (d.canvas ? `<rect width="${d.w}" height="${d.h}" fill="url(#${id}-dots)"/>` : '') +
    (d.groups ?? []).map((g) => `<g${g.id ? ` data-id="${g.id}"` : ''} class="g">${group(g)}</g>`).join('') +
    (d.canvas ? '' : `<g class="lines">${lines.map((l) => l[0]).join('')}</g>`) +
    d.nodes.map((n) => `<g data-id="${n.id}" class="n">${SHAPES[n.k](n)}${chip(n)}</g>`).join('') +
    (d.canvas ? `<g class="lines">${lines.map((l) => l[0]).join('')}</g>` : '') +
    `<g class="labels">${lines.map((l) => l[1]).join('')}</g></svg>`
}
