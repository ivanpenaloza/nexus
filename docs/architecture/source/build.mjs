// node docs/architecture/source/build.mjs           writes the .svg, the .drawio and the page
// node docs/architecture/source/build.mjs --check   fails when one of them is not up to date
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { drawio } from './drawio.mjs'
import { iconsOf, route, svg, symbols, travel } from './render.mjs'
import { PARTS, PROCESSES, STAGES, stage } from './stages.mjs'
import { UML } from './uml.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..')
const read = (name) => readFileSync(join(here, name), 'utf8')
const icons = JSON.parse(read('aws-icons.json'))
const all = [...STAGES.map((_, i) => stage(i)), ...UML]
const problems = []

STAGES.forEach((s, i) => {
  const d = stage(i)
  const ids = new Set([...d.nodes, ...d.groups].map((n) => n.id))
  for (const n of d.nodes) if (n.k !== 'label' && !PARTS[n.id]) problems.push(`${s.id}: ${n.id} has no explanation`)
  for (const p of PROCESSES.filter((p) => p.in.includes(i))) for (const [a, b] of p.steps) for (const x of [a, b]) if (!ids.has(x)) problems.push(`${s.id}: "${p.name}" goes through ${x}, which is not in that stage`)
  if (!problems.length) for (const p of PROCESSES.filter((p) => p.in.includes(i))) for (const [a, b] of p.steps) if (!travel(d, a, b)) problems.push(`${s.id}: "${p.name}" goes from ${a} to ${b}, and no line joins them`)
  for (const n of d.nodes) for (const o of d.nodes) if (n.id < o.id && n.x < o.x + o.w && o.x < n.x + n.w && n.y < o.y + o.h && o.y < n.y + n.h) problems.push(`${s.id}: ${n.id} is over ${o.id}`)
  for (const e of d.edges) { const p = route(e, new Map([...d.groups, ...d.nodes].map((n) => [n.id, n]))); for (let k = 1; k < p.length; k++) for (const n of d.nodes) if (Math.max(p[k - 1][0], p[k][0]) > n.x + 1 && Math.min(p[k - 1][0], p[k][0]) < n.x + n.w - 1 && Math.max(p[k - 1][1], p[k][1]) > n.y + 1 && Math.min(p[k - 1][1], p[k][1]) < n.y + n.h - 1) problems.push(`${s.id}: the line ${e.a} > ${e.b} crosses the card ${n.id}`) }
})

const files = new Map()
for (const d of all) {
  files.set(`${d.id}.svg`, svg(d, { defs: symbols(icons, iconsOf(d)) }) + '\n')
  files.set(`${d.id}.drawio`, drawio(d, icons))
}
const used = new Set(all.flatMap((d) => [...iconsOf(d)]))
// The page uses the same drawing code, without the words that only a module understands.
const render = read('render.mjs').replace(/^export /gm, '')
const data = JSON.stringify({ stages: STAGES.map((s, i) => ({ ...s, d: stage(i) })), uml: UML, parts: PARTS, processes: PROCESSES }).replace(/</g, '\\u003c')
const fill = { ICONS: symbols(icons, used), RENDER: render, DATA: data }
files.set('index.html', read('page.html').replace(/\/\*(ICONS|RENDER|DATA)\*\/|<!--(ICONS)-->/g, (_, a, b) => fill[a ?? b]))

const check = process.argv.includes('--check')
for (const [name, body] of files) {
  const path = join(out, name)
  if (!check) writeFileSync(path, body)
  else if (!existsSync(path) || readFileSync(path, 'utf8') !== body) problems.push(`${name} is not up to date`)
}
for (const name of readdirSync(out)) if (/\.(svg|drawio)$/.test(name) && !files.has(name)) problems.push(`${name} is not made by the build`)
if (problems.length) {
  console.error(problems.join('\n') + '\nRun: node docs/architecture/source/build.mjs')
  process.exit(1)
}
console.log(`${files.size} files ${check ? 'are up to date' : 'written'}: ${all.length} diagrams and the page`)
