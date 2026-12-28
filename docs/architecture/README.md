# Architecture of Nexus

What Nexus is made of, from today to its North Star, for whoever continues it and for the people who approve it.

**Start with [index.html](index.html).** Open it in a browser: choose a stage, follow a process step by step, and press any part to read about it.

The same in words, with what each step needs and costs, is in **[infrastructure.md](infrastructure.md)**. To do the first step, follow [deploy.md](../deploy.md).

**Only the first diagram runs today, and also [the data](12-data.svg), as folders of this computer.** The code of the second, the first server, is ready and nothing of it was created in AWS. The others are planned. In the UML diagrams, "new" means that it does not exist yet; in the stages, it means new in that stage.

## The six stages

The prices are for 10 people, from Monday to Friday, 8:00 to 18:00, with the assistant and tax, and all are calculated in the same way (`source/costs.mjs`).

| Stage | Diagram | Cost |
|---|---|---|
| Today: one computer | [01](01-architecture-today.svg) | $0 of servers |
| First server: one machine with Docker Compose, and PostgreSQL managed by AWS | [02](02-architecture-server.svg) | $75 a month |
| Long trainings: k3s, files in S3, and a machine that is off until a long training needs it | [03](03-architecture-long-trainings.svg) | $92 a month |
| Rehearsal of EKS, for one day | [04](04-architecture-rehearsal.svg) | $2.42, once |
| Nexus moves into EKS | [05](05-architecture-platform.svg) | $196 a month |
| North Star: EKS in two zones | [06](06-architecture-north-star.svg) | $244 a month |

![The way from today to the North Star](13-way-to-north-star.svg)

## The other diagrams

| Diagram | Notation |
|---|---|
| [Flowchart: from a file to a model in production](14-flowchart.svg), also as a [picture](14-flowchart.png) | Classic flowchart |
| [Components, with their ports and adapters](07-components.svg) | UML component diagram |
| [Deployment of the first server](08-deployment-server.svg) | UML deployment diagram, with AWS icons |
| [Deployment of the North Star](09-deployment-north-star.svg) | UML deployment diagram, with AWS icons |
| [From a file to a model in production](10-flow.svg) | UML activity diagram |
| [What happens when someone presses *Make a version*](11-sequence.svg) | UML sequence diagram |
| [The data: bronze, silver, gold and ml](12-data.svg). Every path, who writes it and what is checked: [medallion.md](medallion.md) | AWS icons |

The six stages are drawn as in AWS Infrastructure Composer (before, Application Composer): always on white, with cards, ports and lines that never cross a card.

Each one is also a `.drawio` file, to open in [draw.io](https://app.diagrams.net).

## Open it in AWS Infrastructure Composer

[`composer/first-server.template.yaml`](composer/first-server.template.yaml) and [`composer/north-star.template.yaml`](composer/north-star.template.yaml) open in the real tool: in the AWS console, CloudFormation > Infrastructure Composer > Menu > Open > Template file.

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
| `costs.mjs` | What each stage costs. The build fails when a text says another price |
| `page.html` | The interactive page |
| `render.mjs`, `drawio.mjs` | How the shapes are drawn, in SVG and in draw.io |
| `aws-icons.json` | The official AWS icons that are used, from the set of July 2026 |
