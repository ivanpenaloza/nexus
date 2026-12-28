<!-- Made by docs/architecture/source/build.mjs. Change costs.mjs or costs-page.mjs there, never this file. -->

# What Nexus costs each month

The whole infrastructure of each plan, in US dollars, for 10 people. Prices of AWS in Oregon (us-west-2), read on 28 December 2026.

| Plan | Total each month, with everything and tax |
|---|---|
| **Now: one server with K3s** | **$85** |
| **EKS: a group of machines for each kind of work** | **$258** |
| **North Star: EKS in two zones, with a firewall** | **$309** |

All three are calculated in the same way: on from Monday to Friday, 8:00 to 18:00, paid by the hour, with no contract.

## What is inside

| Each month | Now, K3s | EKS | North Star |
|---|---:|---:|---:|
| Machines of Nexus | 26.76 | 26.76 | 53.52 |
| Database looked after by AWS | 6.08 | 6.08 | 12.15 |
| Public addresses | 1.18 | 1.18 | 2.36 |
| Files in S3 | 3.03 | 3.03 | 3.03 |
| S3 seen as folders (S3 Files) | 3.90 | 3.90 | 3.90 |
| Images, alarms, mail, uploads | 1.10 | 1.10 | 1.10 |
| Disks: server, data, long trainings | 5.28 | — | — |
| A copy of the data disk each day | 1.00 | — | — |
| Tests of each change | 2.80 | 2.80 | 2.80 |
| Assistant, 10 questions a day in all | 21.73 | 21.73 | 21.73 |
| Disks, only while machines are on | — | 0.91 | 1.69 |
| Machines of the trainings | — | 4.83 | 4.83 |
| The cluster, also at night | — | 73.00 | 73.00 |
| Load balancer, also at night | — | 17.59 | 17.59 |
| Logs, and images made by AWS | — | 1.86 | 1.86 |
| Firewall | — | — | 6.60 |
| Domain and own key | — | — | 2.83 |
| Machines for code: VS Code in the browser | — | 57.44 | 57.44 |
| Tax, 16% | 11.66 | 35.55 | 42.63 |
| **Total** | **84.51** | **257.75** | **309.06** |

- **Now** has no machines for code: VS Code in the browser runs in the same server, for three people at once. While it is full, the others use the simple editor of Nexus. The price assumes that later people use VS Code on their own computers, which is not built yet.
- **EKS** has two machines for code, because one is enough for 8 people. Without them it is $191, and the North Star is $242.
- In EKS, the cluster and its load balancer are paid also at night: together they are about $105 with tax.

## What is added only when it is used

| | Price, with tax |
|---|---|
| One hour of the machine of the long trainings | $0.07. A training of 3 days is about $5 |
| One hour of the server outside its hours, because something is still running | $0.16 |
| 10 more questions to the assistant in each working day | up to $25 a month |

## What is not inside

The licences of Claude, Kiro and GitHub Copilot, and the laptops: they are not part of AWS.

The amounts of use (100 GB of files, 40 runs of the tests, 10 questions a day) are guesses until there is a month of real use. AWS warns by email when the spending reaches half, 80% and all of the budget.
