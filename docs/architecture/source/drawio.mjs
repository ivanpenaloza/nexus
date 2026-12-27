// The same diagrams as draw.io files. Every shape is a normal shape of draw.io that can be moved.
import { esc, route } from './render.mjs'

const plain = (s) => s.replace(/var\([^,]+,([^)]+)\)/g, '$1')
const FILLS = { computer: ['#f1f1ed', '#7d7d76'], server: ['#fdeedd', '#ed7100'], managed: ['#f8e3f9', '#c925d1'], eks: ['#e9defd', '#8c4fff'], s3: ['#ebf3d7', '#7aa116'], stop: ['#fbe3e6', '#dd344c'] }
const GROUPS = {
  cloud: 'shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_aws_cloud_alt;strokeColor=#242F3E;', region: 'shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_region;strokeColor=#00A4A6;dashed=1;',
  vpc: 'shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_vpc2;strokeColor=#8C4FFF;', ec2: 'shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.group_ec2_instance_contents;strokeColor=#ED7100;',
  eks: 'strokeColor=#ED7100;', zone: 'strokeColor=#147EBA;dashed=1;', plain: 'strokeColor=#4d4d48;', soft: 'strokeColor=#55554f;dashed=1;', lane: 'strokeColor=#55554f;',
}

export function drawio(d, icons) {
  const cells = []
  let id = 2
  const image = (name) => {
    const body = icons[name].body.replace(/currentColor/g, '#242F3E')
    return 'data:image/svg+xml,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icons[name].box}">${body}</svg>`).toString('base64')
  }
  const cell = (value, style, x, y, w, h) => {
    cells.push(`<mxCell id="${id}" value="${esc(value)}" style="${esc(plain(style))}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`)
    return id++
  }
  const picture = (name, x, y, size) => cell('', `shape=image;aspect=fixed;imageAspect=0;image=${image(name)};`, x, y, size, size)
  const two = (t, s, kind) => (kind ? `<font style="font-size:11px">«${esc(kind)}»</font><br>` : '') + `<b>${esc(t).replace(/\n/g, '<br>')}</b>` + (s ? `<br><font style="font-size:12px" color="#55554f">${esc(s).replace(/\n/g, '<br>')}</font>` : '')
  const chip = (n) => n.st && cell(n.st, `rounded=1;arcSize=50;html=1;fontSize=11;fontColor=#ffffff;strokeColor=none;fillColor=${n.st === 'new' ? '#0972d3' : '#5f6b7a'};`, n.k === 'card' ? n.x + n.w - n.st.length * 7 - 22 : n.x + n.w - n.st.length * 7 - 7, n.y - 9, n.st.length * 7 + 12, 18)
  const at = new Map()

  for (const g of d.groups ?? []) {
    if (g.k === 'area') {
      cell(g.t, `rounded=1;absoluteArcSize=1;arcSize=24;whiteSpace=wrap;html=1;verticalAlign=top;align=left;spacingLeft=${g.icon ? 32 : 8};spacingTop=2;fontStyle=1;fontSize=13;fontColor=${g.ink ?? '#414d5c'};fillColor=${g.fill ?? '#f4f6f8'};strokeColor=${g.line ?? '#b6bec9'};${g.dash ? 'dashed=1;' : ''}`, g.x, g.y, g.w, g.h)
      if (g.icon) picture(g.icon, g.x + 10, g.y + 6, 20)
    } else if (g.k === 'node3d') {
      cell(`«${g.kind}»<br><u><b>${esc(g.t)}</b></u>`, `shape=cube;size=12;direction=south;html=1;whiteSpace=wrap;verticalAlign=top;align=left;spacingTop=10;spacingLeft=${g.icon ? 46 : 8};fontSize=13;fontColor=#161616;fillColor=${g.inner ? '#f1f1ed' : '#ffffff'};strokeColor=#4d4d48;${g.st === 'later' ? 'dashed=1;' : ''}`, g.x, g.y - 12, g.w + 12, g.h + 12)
      if (g.icon) picture(g.icon, g.x + 10, g.y + 9, 30)
      chip(g)
    } else if (g.k === 'frame') cell(g.kind, 'shape=umlFrame;whiteSpace=wrap;html=1;width=50;height=22;fontStyle=1;fontColor=#161616;strokeColor=#4d4d48;', g.x, g.y, g.w, g.h)
    else {
      const aws = GROUPS[g.k].includes('mxgraph')
      const mine = g.k === 'eks'
      cell(g.t, `${GROUPS[g.k]}html=1;whiteSpace=wrap;fillColor=${g.odd ? '#f1f1ed' : 'none'};verticalAlign=top;align=left;spacingLeft=${aws || mine ? 30 : 6};fontStyle=1;fontSize=13;fontColor=#161616;`, g.x, g.y, g.w, g.h)
      if (mine) picture('eks', g.x, g.y, 26)
    }
    if (g.id) at.set(g.id, g)
  }
  for (const n of d.nodes) {
    at.set(n.id, n)
    const [fill, line] = FILLS[n.place] ?? ['#f1f1ed', '#4d4d48']
    const box = `whiteSpace=wrap;html=1;fontSize=14;fontColor=#161616;fillColor=${fill};strokeColor=${line};${n.ghost || n.st === 'later' ? 'dashed=1;' : ''}`
    const { x, y, w, h } = n
    if (n.k === 'card') {
      cell(`<font style="font-size:12px" color="#5f6b7a">${esc(n.s)}</font><br><b>${esc(n.t)}</b>`, `rounded=1;absoluteArcSize=1;arcSize=20;shadow=1;whiteSpace=wrap;html=1;align=left;spacingLeft=10;spacingRight=50;fontSize=15;fontColor=#000716;fillColor=#ffffff;strokeColor=#c6c6cd;${n.ghost || n.st === 'later' ? 'dashed=1;' : ''}`, x, y, w, h)
      picture(n.icon, x + w - 48, y + h / 2 - 18, 36)
    } else if (n.k === 'aws') cell(two(n.t, n.s), `shape=image;aspect=fixed;imageAspect=0;html=1;verticalLabelPosition=bottom;verticalAlign=top;labelBackgroundColor=none;fontSize=13;fontColor=#161616;image=${image(n.icon)};`, x, y, w, h)
    else if (n.k === 'box') cell(n.light ? esc(n.t) : two(n.t, n.s), `rounded=1;arcSize=8;${box}`, x, y, w, h)
    else if (n.k === 'act') cell(two(n.t, n.s), `rounded=1;arcSize=40;${box}`, x, y, w, h)
    else if (n.k === 'comp') { cell(two(n.t, n.s, 'component'), box, x, y, w, h); cell('', 'shape=component;jettyWidth=8;jettyHeight=4;html=1;fillColor=#ffffff;strokeColor=#4d4d48;', x + w - 28, y + 9, 18, 16) }
    else if (n.k === 'artifact') { cell(two(n.t, n.s, n.kind ?? 'artifact'), box.replace(fill, '#ffffff'), x, y, w, h); cell('', 'shape=note;size=5;html=1;fillColor=#ffffff;strokeColor=#4d4d48;', x + w - 21, y + 7, 13, 16) }
    else if (n.k === 'port') cell(n.t, 'ellipse;html=1;verticalLabelPosition=top;verticalAlign=bottom;labelPosition=center;align=center;fontStyle=1;fontSize=13;fontColor=#161616;fillColor=#ffffff;strokeColor=#4d4d48;strokeWidth=2;', x, y, w, h)
    else if (n.k === 'dec') cell(n.t, 'rhombus;whiteSpace=wrap;html=1;fontSize=12;fontColor=#161616;spacingLeft=24;spacingRight=24;' + `fillColor=${n.fill ?? '#ffffff'};strokeColor=${n.line ?? '#4d4d48'};`, x, y, w, h)
    else if (n.k === 'term') cell(n.bad ? esc(n.t) : `<b>${esc(n.t)}</b>`, `rounded=1;arcSize=50;whiteSpace=wrap;html=1;fontSize=${n.bad ? 12 : 15};fontColor=${n.bad ? '#161616' : '#ffffff'};fillColor=${n.bad ? '#fdf0f1' : '#0972d3'};strokeColor=${n.bad ? '#dd344c' : '#0972d3'};`, x, y, w, h)
    else if (n.k === 'proc') cell(two(n.t, n.s), 'whiteSpace=wrap;html=1;fontSize=14;fontColor=#161616;fillColor=#ffffff;strokeColor=#4d4d48;', x, y, w, h)
    else if (n.k === 'io') cell(two(n.t, n.s), 'shape=parallelogram;perimeter=parallelogramPerimeter;fixedSize=1;size=20;whiteSpace=wrap;html=1;fontSize=14;fontColor=#161616;fillColor=#f1ecfb;strokeColor=#7d5bbf;', x, y, w, h)
    else if (n.k === 'disk') cell(two(n.t, n.s), 'shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=9;whiteSpace=wrap;html=1;fontSize=14;fontColor=#161616;fillColor=#ebf3d7;strokeColor=#6b8f12;', x, y, w, h)
    else if (n.k === 'start') cell('', 'ellipse;html=1;fillColor=#161616;strokeColor=#161616;', x, y, w, h)
    else if (n.k === 'end') { cell('', 'ellipse;html=1;fillColor=#ffffff;strokeColor=#161616;strokeWidth=2;', x, y, w, h); cell('', 'ellipse;html=1;fillColor=#161616;strokeColor=#161616;', x + 5, y + 5, w - 10, h - 10) }
    else if (n.k === 'stop') cell(n.t, 'shape=sumEllipse;perimeter=ellipsePerimeter;html=1;verticalLabelPosition=bottom;verticalAlign=top;fontSize=12;fontColor=#161616;fillColor=#ffffff;strokeColor=#dd344c;strokeWidth=2;labelWidth=94;whiteSpace=wrap;', x, y, w, h)
    else if (n.k === 'life') cell(two(n.t, n.s), `shape=umlLifeline;perimeter=lifelinePerimeter;container=0;size=${n.hh};${box}`, x, y, w, h)
    else if (n.k === 'bar') cell('', 'html=1;fillColor=#ffffff;strokeColor=#4d4d48;', x, y, w, h)
    else if (n.k === 'label') cell(n.t, `text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;spacing=0;fontSize=${n.size ?? 14};fontColor=#161616;${n.bold ? 'fontStyle=1;' : ''}`, x, y - 2, w, h + 4)
    else throw new Error(`draw.io does not know the shape ${n.k}`)
    chip(n)
  }
  for (const e of d.edges) {
    const p = route(e, at)
    if (e.wire) {
      const [a, b] = [p[0], p[p.length - 1]]
      cells.push(`<mxCell id="${id++}" style="endArrow=oval;startArrow=oval;endFill=1;startFill=0;startSize=9;endSize=9;html=1;rounded=1;arcSize=20;strokeColor=#5f6b7a;strokeWidth=1.7;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${a[0]}" y="${a[1]}" as="sourcePoint"/><mxPoint x="${b[0]}" y="${b[1]}" as="targetPoint"/><Array as="points">${p.slice(1, -1).map((c) => `<mxPoint x="${c[0]}" y="${c[1]}"/>`).join('')}</Array></mxGeometry></mxCell>`)
      continue
    }
    const end = { none: 'none', socket: 'halfCircle', open: 'open', real: 'block' }[e.end] ?? 'block'
    const [first, last] = [p[0], p[p.length - 1]]
    const long = p.slice(1).map((c, i) => Math.hypot(c[0] - p[i][0], c[1] - p[i][1]))
    const best = long.indexOf(Math.max(...long))
    const label = e.t ? [e.lx ?? (p[best][0] + p[best + 1][0]) / 2, e.ly ?? (p[best][1] + p[best + 1][1]) / 2 - (Math.abs(p[best][1] - p[best + 1][1]) < 1 ? 7 : -4)] : null
    cells.push(`<mxCell id="${id++}" style="endArrow=${end};html=1;rounded=0;strokeColor=#4d4d48;strokeWidth=1.5;endSize=${end === 'halfCircle' ? 7 : 6};${e.dash ? 'dashed=1;' : ''}" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${first[0]}" y="${first[1]}" as="sourcePoint"/><mxPoint x="${last[0]}" y="${last[1]}" as="targetPoint"/>${p.length > 2 ? `<Array as="points">${p.slice(1, -1).map((c) => `<mxPoint x="${c[0]}" y="${c[1]}"/>`).join('')}</Array>` : ''}</mxGeometry></mxCell>`)
    if (label) { const w = Math.max(...e.t.split('\n').map((s) => s.length)) * 6.6 + 6; cell(e.t, `text;html=1;align=${e.at === 'start' ? 'left' : 'center'};verticalAlign=middle;spacing=0;fontSize=12;fontColor=#161616;labelBackgroundColor=#ffffff;`, e.at === 'start' ? label[0] : label[0] - w / 2, label[1] - 12, w, 16) }
  }
  return `<mxfile host="nexus"><diagram id="${d.id}" name="${esc(d.title)}"><mxGraphModel dx="0" dy="0" grid="1" gridSize="10" page="1" pageWidth="${d.w}" pageHeight="${Math.ceil(d.h)}" background="#ffffff"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('\n')}</root></mxGraphModel></diagram></mxfile>\n`
}
