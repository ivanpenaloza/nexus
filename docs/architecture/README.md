# Architecture of Nexus

What Nexus is made of, from today to its North Star, for whoever continues it and for the people who approve it.

**Start with [index.html](index.html).** Open it in a browser: choose a stage, follow a process step by step, and press any part to read about it.

The same in words, with what each stage needs and costs, is in **[infrastructure.md](infrastructure.md)**. To install it, follow [deploy.md](../deploy.md): one command, `scripts/server.sh install`, creates everything from a clone.

**There is one stage now: one server with K3s.** Its code is in this repository. EKS and the North Star come later. In the UML diagrams, "new" means that it does not exist yet; in the stages, it means new in that stage, and "later" means that it is not built.

## The four stages

The prices are for 10 people, from Monday to Friday, 8:00 to 18:00, with the assistant and tax, and all are calculated in the same way. **Every line is in [costs.md](../costs.md).**

| Stage | Diagram | Cost |
|---|---|---|
| Today: one computer | [01](01-architecture-today.svg) | $0 of servers |
| **Now: one server with K3s**, PostgreSQL managed by AWS, files in S3, and a machine only for long trainings, off until one waits | [02](02-architecture-server.svg) | $85 a month |
| EKS, with a group of machines for each kind of work. First, one day of rehearsal: $2.66, once | [03](03-architecture-eks.svg) | $258 a month |
| North Star: EKS in two zones | [04](04-architecture-north-star.svg) | $309 a month |

EKS and the North Star include two machines for VS Code in the browser. Without them they are $191 and $242.

![The way from today to the North Star](13-way-to-north-star.svg)

## The other diagrams

| Diagram | Notation |
|---|---|
| [Flowchart: from a file to a model in production](14-flowchart.svg), also as a [picture](14-flowchart.png) | Classic flowchart |
| [From K3s to EKS: what stays and what changes](05-from-k3s-to-eks.svg) | UML dependencies |
| [A training of days, while the server is off](06-long-training.svg) | UML sequence diagram |
| [Components, with their ports and adapters](07-components.svg) | UML component diagram |
| [Deployment of the server, with K3s](08-deployment-server.svg) | UML deployment diagram, with AWS icons |
| [Deployment of the North Star](09-deployment-north-star.svg) | UML deployment diagram, with AWS icons |
| [From a file to a model in production](10-flow.svg) | UML activity diagram |
| [What happens when someone presses *Make a version*](11-sequence.svg) | UML sequence diagram |
| [The data: bronze, silver, gold and ml](12-data.svg). Every path, who writes it and what is checked: [medallion.md](medallion.md) | AWS icons |

The four stages are drawn as in AWS Infrastructure Composer (before, Application Composer): always on white, with cards, ports and lines that never cross a card.

Each one is also a `.drawio` file, to open in [draw.io](https://app.diagrams.net).

## Open it in AWS Infrastructure Composer

[`composer/server.template.yaml`](composer/server.template.yaml) and [`composer/north-star.template.yaml`](composer/north-star.template.yaml) open in the real tool: in the AWS console, CloudFormation > Infrastructure Composer > Menu > Open > Template file.

They are only drawings. Nexus is built with Terraform, and a rule in each template refuses to create it. That tool shows only AWS resources, so what runs inside the server or inside EKS is in the page and in the UML diagrams. The sizes of the North Star are examples. Unlike the other files, these two are written by hand: when the AWS resources of a stage change, change them too, and check them with `uvx cfn-lint`.

## Change a diagram

All the other files here, and [costs.md](../costs.md), are made from `source/`. Change it there and build again; what is changed by hand in a `.drawio` or a `.svg` is lost at the next build.

```bash
node docs/architecture/source/build.mjs           # writes every file
node docs/architecture/source/build.mjs --check   # fails if one is not up to date
```

The build does not make `14-flowchart.png`. After changing the flowchart, make the picture again, with Google Chrome and from `docs/architecture/`. The size is that of the `viewBox` in the `.svg`:

```bash
google-chrome --headless --hide-scrollbars --force-device-scale-factor=2 --window-size=1832,1298 --screenshot=14-flowchart.png "file://$PWD/14-flowchart.svg"
```

| File in `source/` | What it has |
|---|---|
| `stages.mjs` | The four stages, what each part is, and the processes that can be followed |
| `uml.mjs` | The flowchart, the UML diagrams, the move to EKS, a training of days, the data, and the way to the North Star |
| `costs.mjs`, `costs-page.mjs` | What each stage costs, the only source of the prices, and the words of `docs/costs.md`. The build fails when a text says another price |
| `page.html` | The interactive page |
| `render.mjs`, `drawio.mjs` | How the shapes are drawn, in SVG and in draw.io |
| `aws-icons.json` | The official AWS icons that are used, from the set of July 2026 |
