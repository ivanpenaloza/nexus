# Architecture of Nexus

What Nexus is made of, from today to its North Star, for whoever continues it and for the people who approve it.

**Start with [index.html](index.html).** Open it in a browser: choose a stage, follow a process step by step, and press any part to read about it.

**Only the first diagram exists today, and also [the data](12-data.svg), as folders of this computer.** In both, models are made in Nexus: files, trainings, versions and scores. The others are planned. In the UML diagrams, "new" means that it does not exist yet; in the stages, it means new in that stage.

## The six stages

| Stage | Diagram | Cost |
|---|---|---|
| Today: one computer | [01](01-architecture-today.svg) | $0 of servers |
| Demonstration: one server of 16 GB, with k3s inside | [02](02-architecture-demonstration.svg) | $78.30 a month, with the assistant and tax |
| Rehearsal of EKS, for one day | [03](03-architecture-rehearsal.svg) | $2.42, once |
| The database moves to PostgreSQL managed by AWS | [04](04-architecture-database.svg) | Not priced yet |
| Nexus moves into EKS | [05](05-architecture-platform.svg) | Not priced yet |
| North Star: EKS in two zones | [06](06-architecture-north-star.svg) | From $659 a month with 10 people, before tax and without the assistant |

![The way from today to the North Star](13-way-to-north-star.svg)

## The other diagrams

| Diagram | Notation |
|---|---|
| [Flowchart: from a file to a model in production](14-flowchart.svg), also as a [picture](14-flowchart.png) | Classic flowchart |
| [Components, with their ports and adapters](07-components.svg) | UML component diagram |
| [Deployment of the demonstration](08-deployment-demonstration.svg) | UML deployment diagram, with AWS icons |
| [Deployment of the North Star](09-deployment-north-star.svg) | UML deployment diagram, with AWS icons |
| [From a file to a model in production](10-flow.svg) | UML activity diagram |
| [What happens when someone presses *Make a version*](11-sequence.svg) | UML sequence diagram |
| [The data: bronze, silver, gold and ml](12-data.svg). Every path, who writes it and what is checked: [medallion.md](medallion.md) | AWS icons |

The six stages are drawn as in AWS Infrastructure Composer (before, Application Composer): always on white, with cards, ports and lines that never cross a card.

Each one is also a `.drawio` file, to open in [draw.io](https://app.diagrams.net).

## Open it in AWS Infrastructure Composer

[`composer/demonstration.template.yaml`](composer/demonstration.template.yaml) and [`composer/north-star.template.yaml`](composer/north-star.template.yaml) open in the real tool: in the AWS console, CloudFormation > Infrastructure Composer > Menu > Open > Template file.

They are only drawings. Nexus is built with Terraform, and a rule in each template refuses to create it. That tool shows only AWS resources, so what runs inside the server or inside EKS is in the page and in the UML diagrams. The sizes of the North Star are examples. Unlike the other files, these two are written by hand: when the AWS resources of a stage change, change them too, and check them with `uvx cfn-lint`.

## Change a diagram

All the other files here are made from `source/`. Change it there and build again; what is changed by hand in a `.drawio` or a `.svg` is lost at the next build.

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
| `stages.mjs` | The six stages, what each part is, and the processes that can be followed |
| `uml.mjs` | The flowchart, the UML diagrams, the data, and the way to the North Star |
| `page.html` | The interactive page |
| `render.mjs`, `drawio.mjs` | How the shapes are drawn, in SVG and in draw.io |
| `aws-icons.json` | The official AWS icons that are used, from the set of July 2026 |
