// docs/costs.md: what each plan costs, line by line. build.mjs writes it; correct the words here.
import { CODE, dollars, EDITOR_MACHINES, HOUR, lines, TAX, total, withoutCode } from './costs.mjs'

const PLANS = ['server', 'eks', 'north']
const money = (v) => (v ? v.toFixed(2) : '—')

export function costsPage() {
  const all = PLANS.map((s) => new Map(lines(s)))
  // The lines of now first, in their order, and at the end the machines for code.
  const names = [...new Set(all.flatMap((m) => [...m.keys()]))].filter((n) => n !== CODE).concat(CODE)
  const row = (name, v) => `| ${name} | ${v.map(money).join(' | ')} |`
  const rows = names.map((n) => row(n, all.map((m) => m.get(n))))
  rows.push(row(`Tax, ${TAX * 100}%`, PLANS.map((s) => total(s) - total(s) / (1 + TAX))))
  const night = ['The cluster, also at night', 'Load balancer, also at night'].reduce((sum, n) => sum + all[1].get(n), 0) * (1 + TAX)
  return `<!-- Made by docs/architecture/source/build.mjs. Change costs.mjs or costs-page.mjs there, never this file. -->

# What Nexus costs each month

The whole infrastructure of each plan, in US dollars, for 10 people. Prices of AWS in Oregon (us-west-2), read on 28 December 2026.

| Plan | Total each month, with everything and tax |
|---|---|
| **Now: one server with K3s** | **$${dollars('server')}** |
| **EKS: a group of machines for each kind of work** | **$${dollars('eks')}** |
| **North Star: EKS in two zones, with a firewall** | **$${dollars('north')}** |

All three are calculated in the same way: on from Monday to Friday, 8:00 to 18:00, paid by the hour, with no contract.

## What is inside

| Each month | Now, K3s | EKS | North Star |
|---|---:|---:|---:|
${rows.join('\n')}
| **Total** | ${PLANS.map((s) => `**${total(s).toFixed(2)}**`).join(' | ')} |

- **Now** has no machines for code: VS Code in the browser runs in the same server, for three people at once. While it is full, the others use the simple editor of Nexus. The price assumes that later people use VS Code on their own computers, which is not built yet.
- **EKS** has ${EDITOR_MACHINES === 2 ? 'two' : EDITOR_MACHINES} machines for code, because one is enough for 8 people. Without them it is $${withoutCode('eks')}, and the North Star is $${withoutCode('north')}.
- In EKS, the cluster and its load balancer are paid also at night: together they are about $${Math.round(night)} with tax.

## What is added only when it is used

| | Price, with tax |
|---|---|
| One hour of the machine of the long trainings | $${HOUR.long.toFixed(2)}. A training of 3 days is about $${Math.round(HOUR.long * 72)} |
| One hour of the server outside its hours, because something is still running | $${HOUR.server.toFixed(2)} |
| 10 more questions to the assistant in each working day | up to $${Math.round(lines('server').at(-1)[1] * (1 + TAX))} a month |

## What is not inside

The licences of Claude, Kiro and GitHub Copilot, and the laptops: they are not part of AWS.

The amounts of use (100 GB of files, 40 runs of the tests, 10 questions a day) are guesses until there is a month of real use. AWS warns by email when the spending reaches half, 80% and all of the budget.
`
}
