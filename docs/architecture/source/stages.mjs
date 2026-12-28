// The architecture in four stages, from this computer to the North Star. Every part keeps its id
// and, when it can, its place, so the page can show what moves.
import { dollars, EDITORS, HOUR, REHEARSAL, withoutCode } from './costs.mjs'

const W = 176
const H = 64
const card = (icon, id, x, y, t, s, o = {}) => ({ id, k: 'card', icon, x, y, w: W, h: H, t, s, ...o })
const area = (id, x, y, w, h, t, o = {}) => ({ id, k: 'area', x, y, w, h, t, ...o })
const ORANGE = { fill: '#fff8f0', line: '#ed7100', ink: '#a34d00' }

export const STAGES = [
  { id: 'today', name: 'Today', file: '01-architecture-today', title: 'Today: everything on one computer',
    claim: 'Nexus runs in Docker Compose on one computer. AWS gives only the AI, the voice, the settings and the repository.',
    cost: '$0 of servers', note: 'Only the assistant costs money, by question.',
    changes: ['The portal, the API, MLflow, Airflow and the database are containers on this computer.', 'Models are made in Nexus: files, trainings, versions and scores. Their code runs alone, in a container without network.', 'If this computer stops, everything stops.'],
    needs: 'Nothing. It works now.', back: 'It stays available in every later stage, to develop and test.' },
  { id: 'server', name: 'One server, with K3s', file: '02-architecture-server', title: 'The agreed stage: one server with K3s, and a machine only for long trainings',
    claim: 'One server holds Nexus and a small Kubernetes (K3s) for the trainings. The ones of days go to another machine, which is off until one waits. AWS looks after the database, and the files are in S3.',
    cost: `$${dollars('server')} a month`, note: `For 10 people, everything included: server, database, files, tests, assistant and tax. Only the hours of the machine of the long trainings are apart: $${HOUR.long.toFixed(2)} each, so 3 days are about $5.`,
    changes: ['Nexus, MLflow and Airflow stay in Docker Compose, now on one server, r6a.large.', 'K3s, in the same server, runs each short training and each score as a Pod, without network.', 'VS Code in the browser is also a Pod, one for each person, for three people at once.', 'A training of days has its own machine: it blocks nobody, and the server can turn off at 18:00.', 'Long trainings save their progress every 10 minutes, and go on from there after a failure.', 'The files are in five S3 buckets, which the programs see as folders.', 'CloudFront is the only entrance, and lets in only our addresses. No door is open to the internet.'],
    needs: 'An AWS account, the addresses of the people, and a yes to the Terraform plan. One command creates it all from a clone: scripts/server.sh install. VS Code on the computer of each person is not built yet.', back: 'Turn the server off. Nexus still works on the computer, and only the disks, the files and the copies are paid.' },
  { id: 'eks', name: 'EKS', file: '03-architecture-eks', title: 'EKS: the same Pods, with a group of machines for each kind of work',
    claim: 'Amazon EKS takes the place of K3s. Four groups of machines: platform, editors, trainings and long. Each one is on only while it has work.',
    cost: `$${dollars('eks')} a month`, note: `For 10 people, in the same hours, everything included, also two machines for VS Code in the browser. Without them it is $${withoutCode('eks')}. About $105 of it is the cluster and its load balancer, which AWS charges also at night.`,
    changes: ['Trainings move without new code: the same image, the same Kubernetes files with another overlay, and the same folders of S3.', 'The autoscaler of Kubernetes turns machines on, in place of our small program in the server.', 'Nexus, MLflow and Airflow also become Pods. Their Kubernetes files are still to be written.', 'VS Code in the browser moves to its own group of machines, so many more people can have it open.', 'The database and the files do not move. The old server stays off, but ready, for some days.'],
    needs: `First a rehearsal: a small cluster for 8 hours, for $${REHEARSAL.toFixed(2)} once, where the same training and the same safety tests must pass. Then a quiet evening for the change.`, back: 'Turn on the old server and point CloudFront to it again.' },
  { id: 'north', name: 'North Star', file: '04-architecture-north-star', title: 'North Star: EKS in two zones, that grows with people',
    claim: 'The same groups of machines in two zones, a database with a standby copy, and a firewall.',
    cost: `$${dollars('north')} a month`, note: `For 10 people, in the same hours, everything included, also two machines for VS Code in the browser. Without them it is $${withoutCode('north')}.`,
    changes: ['A second zone: if one fails, the other continues, and the database has a standby copy.', 'The firewall and the security review come before any real data.', 'Real data only after compliance agrees. Spark is added when it is needed.'],
    needs: 'The security review, the agreement of compliance, and two people who look after Kubernetes.', back: 'Real data enters last, so every step before it can still be undone.' },
]

/** Every line goes from the right side of a card to the left side of the next one, in its own lane. */
export function stage(i) {
  const S = STAGES[i]
  const eks = i >= 2
  const north = i === 3
  const dx = eks ? 210 : 0 // room for the load balancer
  const dy = i ? 76 : 0 // room for the fifth bucket
  const [A, B, C] = [412 + dx, 648 + dx, 884 + dx] // the three columns inside the server
  const [L, R] = [1164 + dx, 1366 + dx] // the two columns of services
  const [lane1, lane2, out] = [618 + dx, 854 + dx, 1120 + dx]
  const bottom = i === 0 ? 806 : north ? 966 : 932
  const groups = []
  const nodes = []
  const edges = []
  const wire = (a, b, o = {}) => edges.push({ a, b, d: 'rl', wire: 1, ...o })
  const box = (id, y, t, h = 182) => groups.push(area(id, L - 14, y, 406, h, t))
  /** How far from the middle of a group a line arrives, to be at the height y. */
  const at = (id, y) => { const g = groups.find((g) => g.id === id); return y - g.y - g.h / 2 }

  groups.push(area('cloud', i ? 156 : 1104, 14, i ? 1420 + dx : 472, bottom - 14, 'AWS Cloud', { fill: '#ffffff', line: '#242f3e', icon: 'g_cloud' }))
  if (i) groups.push(area('vpc', 376, 58, 716 + dx, bottom - 70, 'VPC: private network', { fill: '#faf7ff', line: '#8c4fff', ink: '#6a35d0', icon: 'g_vpc' }))
  groups.push(i ? area('server', 392 + dx, 94, 688, eks ? 636 : 616, !eks ? 'The server, r6a.large: 2 processors, 16 GB' : north ? 'Amazon EKS, in two zones' : 'Amazon EKS', { ...ORANGE, icon: eks ? 'eks' : 'g_ec2' })
    : area('server', 160, 94, 920, 666, 'This computer', { fill: '#f8f9fa' }))
  groups.push(area('compose', i ? A - 10 : 172, 130, i ? 668 : 898, 274, eks ? 'Group platform, r6a.large: in working hours, and while something runs' : 'Docker Compose', { fill: '#ffffff', dash: 1 }))

  nodes.push(card('users', 'people', 14, 268, 'People', 'Browser', { w: 124 }))
  const program = eks ? 'Pod' : 'Container'
  nodes.push(card('box', 'api', A, 268, 'Nexus API', program), card('box', 'airflow', B, 212, 'Airflow', eks ? 'Pods' : '3 containers'), card('box', 'mlflow', C, 212, 'MLflow', program))
  wire('api', 'airflow', { m: lane1 })
  wire('airflow', 'mlflow')

  if (i === 0) {
    nodes.push(card('box', 'portal', 184, 268, 'Portal', 'Container'), card('box', 'jobs', C, 456, 'Steps of a pipeline', 'Inside Airflow'), card('box', 'folder', C, 600, 'Folder /data', 'Files and models'), card('box', 'runner', B, 600, 'Runner', 'No network'))
    wire('people', 'portal')
    wire('portal', 'api')
    wire('airflow', 'jobs', { m: lane2 })
    wire('jobs', 'folder', { d: 'bt' })
    nodes.push(card('box', 'editors', B, 456, 'VS Code', 'No data'))
    wire('api', 'editors', { m: lane1 })
    wire('api', 'runner', { m: lane1 })
    wire('runner', 'folder')
  } else {
    box('files', 94, 'Files: five S3 buckets', 258)
    nodes.push(card('s3', 'bronze', L, 124, 'Bronze', 'S3 bucket'), card('s3', 'silver', R, 124, 'Silver', 'S3 bucket'), card('s3', 'gold', L, 200, 'Gold', 'S3 bucket'), card('s3', 'ml', R, 200, 'ml', 'S3 bucket'),
      card('s3', 'progress', L, 276, 'Trainings', 'Saved progress'), card('s3', 'folders', R, 276, 'S3 Files', 'Buckets as folders'))
    wire('api', 'files', { m: 0, via: [[lane1, 300], [lane1, 168], [L - 14, 168]], to: at('files', 168) })
    wire('airflow', 'files', { via: [[lane2, 244], [lane2, 188], [L - 14, 188]], to: at('files', 188) })

    nodes.push(card('cloudfront', 'cloudfront', 172, 268, 'CloudFront', north ? 'Entrance' : 'Only our addresses'), card('s3', 'web', 172, 406, 'Portal', 'S3 bucket'), card('box', 'desk', 8, 520, 'VS Code', 'Local', { w: 132, st: 'later' }))
    wire('desk', 'cloudfront', { m: 148, to: 14 })
    wire('people', 'cloudfront')
    wire('cloudfront', 'web', { d: 'bt' })
    if (north) {
      nodes.push(card('route53', 'route53', 172, 52, 'Route 53', 'Our domain'), card('waf', 'waf', 172, 160, 'WAF', 'Firewall'))
      wire('route53', 'waf', { d: 'bt' })
      wire('waf', 'cloudfront', { d: 'bt' })
    }
  }
  if (i === 1) {
    wire('cloudfront', 'api')
    nodes.push(card('ebs', 'disk', A, 456, 'Disk, 20 GB', 'Copied each day'))
    wire('api', 'disk', { d: 'bt' })
    groups.push(area('k3s', B - 16, 420, 438, 274, 'Kubernetes (K3s)', { fill: '#ffffff', dash: 1 }), area('g-trainings', C - 10, 448, 196, 192, 'Group trainings'), area('g-editors', A - 8, 562, 194, 106, 'Group editors, in K3s'),
      area('g-long', C - 16, 764, 212, 126, 'Group long, m7a.medium', { ...ORANGE, icon: 'g_ec2' }))
    nodes.push(card('box', 'kube', B, 484, 'K3s', 'Gives the work'), card('box', 'grower', B, 600, 'nexus.sh machines', 'Every half minute'),
      card('box', 'trainings', C, 484, 'Short trainings', 'Pods, no network'), card('box', 'scores', C, 562, 'Scores', 'Pods, no network'), card('box', 'editors', A, 600, 'VS Code', 'One for each person'), card('box', 'long', C, 804, 'Long training', 'Off until one waits'))
    wire('api', 'kube', { m: lane1 })
    wire('kube', 'trainings')
    wire('kube', 'scores', { m: 834 })
    wire('kube', 'grower', { d: 'bt' })
    wire('grower', 'g-long', { m: 846, to: at('g-long', 836) })
    wire('long', 'files', { m: 1106, to: at('files', 308) })
  }
  if (eks) {
    nodes.push(card('elb', 'alb', 396, 268, 'Load balancer', 'Private'))
    wire('cloudfront', 'alb')
    wire('alb', 'api')
    const few = 'On while it has work'
    groups.push(area('g-editors', A - 10, 430, 196, 282, 'Group editors'), area('g-trainings', B - 10, 430, 196, 282, 'Group trainings'), area('g-long', C - 10, 430, 196, 282, 'Group long'))
    nodes.push(card('eks', 'kube', B, 320, 'Kubernetes', 'Gives the work'), card('box', 'grower', C, 320, 'Autoscaler', 'Adds machines'),
      card('ec2', 'm-editors', A, 460, 'r6a.large', few), card('box', 'editors', A, 546, 'VS Code', 'One for each person'),
      card('ec2', 'm-trainings', B, 460, 'm7a.medium', few), card('box', 'trainings', B, 546, 'Short trainings', 'Pods, no network'), card('box', 'scores', B, 626, 'Scores', 'Pods, no network'),
      card('ec2', 'm-long', C, 460, 'm7a.medium', few), card('box', 'long', C, 546, 'Long trainings', 'Pods, no network'))
    wire('api', 'kube', { m: lane1 })
    wire('kube', 'grower')
    wire('grower', 'g-long', { d: 'bt' })
    wire('grower', 'g-trainings', { d: 'bt', m: 414 })
    wire('grower', 'g-editors', { d: 'bt', m: 414 })
    wire('alb', 'editors', { m: 587 })
    wire('long', 'files', { m: 1106 + dx, to: at('files', 308) })
  }

  if (!i) nodes.push(card('box', 'db', C, 324, 'PostgreSQL', 'Container'))
  else nodes.push(card('rds', 'db', eks ? B : A, 804, 'PostgreSQL', north ? 'RDS, zone a' : 'Amazon RDS'))
  if (i === 1) wire('api', 'db', { m: 0, d: 'rr', via: [[lane1 - 8, 300], [lane1 - 8, 836]] })
  else wire('api', 'db', { m: i ? lane1 - 8 : lane1 })
  if (north) { nodes.push(card('rds', 'twin', C, 804, 'Standby copy', 'RDS, zone b')); wire('db', 'twin') }
  if (i === 2) nodes.push(card('ec2', 'old', C, 804, 'Old server, off', 'Kept some days', { ghost: 1 }))

  box('ai', 290 + dy, 'Assistant and mail')
  nodes.push(card('bedrock', 'bedrock', L, 320 + dy, 'Bedrock', 'Claude'), card('transcribe', 'transcribe', R, 320 + dy, 'Transcribe', 'Voice to text'), card('ssm', 'ssm', L, 396 + dy, 'Parameter Store', i ? 'Settings, passwords' : 'Settings'), card('ses', 'ses', R, 396 + dy, 'SES', 'Mail'))
  wire('api', 'ai', { via: [[out, 300], [out, 352 + dy], [L - 14, 352 + dy]], to: at('ai', 352 + dy) })

  box('code', 486 + dy, 'Code and images')
  nodes.push(card('codecommit', 'codecommit', L, 592 + dy, 'CodeCommit', 'Repository'), card('codebuild', 'codebuild', R, 592 + dy, 'CodeBuild', eks ? 'Tests, images' : 'Tests'))
  wire('codecommit', 'codebuild')
  if (i) {
    nodes.push(card('ecr', 'ecr', R, 516 + dy, 'ECR', 'Images'))
    wire('codebuild', 'ecr', { d: 'tb' })
    if (eks) {
      nodes.push(card('codepipeline', 'codepipeline', L, 516 + dy, 'CodePipeline', 'Deploys'))
      wire('ecr', 'codepipeline', { d: 'lr' })
      wire('codepipeline', 'server', { d: 'lr', to: at('server', 548 + dy) })
    } else wire('ecr', 'server', { d: 'lr', to: at('server', 548 + dy) })
    box('operate', 682 + dy, 'Turn on and warn', north ? 182 : 106)
    nodes.push(card('eventbridge', 'schedule', L, 712 + dy, 'EventBridge', 'Turns it on'), card('budgets', 'budgets', R, 712 + dy, 'Budgets', 'Spending alert'))
    wire('schedule', 'server', { d: 'lr', m: out + 14, to: at('server', 696) })
    if (north) nodes.push(card('emr', 'spark', L, 788 + dy, 'EMR Serverless', 'Spark, if needed', { st: 'later' }))
  }

  const before = i ? new Set(stage(i - 1).nodes.map((n) => n.id)) : null
  if (before) for (const n of nodes) if (!before.has(n.id) && !n.st && !n.ghost && n.id !== 'web') n.st = 'new'
  const mark = (ids) => { for (const n of nodes) if (ids.includes(n.id)) n.st = 'moved' }
  if (i === 1) mark(['api', 'airflow', 'mlflow', 'db', 'web'])
  if (i === 2) mark(['api', 'airflow', 'mlflow', 'trainings', 'scores', 'long'])
  return { id: S.file, title: S.title, claim: S.claim, canvas: 1, w: 1590 + dx, h: bottom + 14, groups, nodes, edges }
}

// What each part is, and what happens to it on the way. `move` is shown under the first text.
export const PARTS = {
  people: ['People', 'They work only in Nexus. MLflow, Airflow and Kubernetes stay behind it.', 'The address they open changes when Nexus goes to AWS. In EKS it stays the same, because CloudFront does not move.'],
  portal: ['Portal', 'The web screens, in React. Today a container serves them.', 'In AWS they are plain files in S3, so this container disappears.'],
  web: ['S3: portal', 'The screens of Nexus as plain files. They open even when the server is off, and then say when it opens.', 'It stays the same until the North Star.'],
  api: ['API', 'Python and FastAPI. It knows who may do what, and it is the only one that decides the stage of a version.', 'The same image in every stage. Its Kubernetes files are written for EKS.'],
  airflow: ['Airflow', 'Runs the steps of each pipeline, in order. Nexus reaches it only through the port PipelineEngine.', 'The same containers go to the server. In EKS its Kubernetes files must be written.'],
  mlflow: ['MLflow', 'Records how each version was made, and keeps the model files of XGBoost. It never receives records of customers.', 'The same image in every stage.'],
  db: ['PostgreSQL', 'Three databases: Nexus, MLflow and Airflow.', 'It leaves the containers when Nexus goes to AWS: AWS looks after it, copies it, and can take it back to any minute of the last 7 days. It does not move again.'],
  desk: ['VS Code on the computer of a person', 'NOT built yet. It will be the VS Code that each person already has, with an extension of Nexus: the files go to Nexus, and Train runs there. Customer data never leaves.', 'The price of the server counts on it: VS Code in the browser has room there for three people at once.'],
  kube: ['Kubernetes', 'Nexus asks it for each training and each score, only through the port JobRunner. It chooses a machine of the right group: trainings or long.', 'First it is K3s, a small Kubernetes inside the server. Then it is Amazon EKS: its central part costs $73 a month before tax, also at night.'],
  grower: ['What turns machines on', 'It looks for a training that waits without a machine, and turns one on. The machine goes off when it has nothing to do.', 'In the server it is a small program, nexus.sh machines, every half minute. In EKS it is the autoscaler of Kubernetes, and our program is not needed.'],
  trainings: ['Short trainings', 'Each one is a Pod: no network, no passwords, with a limit of memory. A trusted step brings its files and takes out the result. In the server, one at a time and the others wait.', 'The same Pods go from K3s to EKS. There they have machines of their own, and many can run at once.'],
  scores: ['Scores', 'The model gives a number to each customer. It asks for little, so a person who wants one score does not wait for a training.', 'The same Pods go from K3s to EKS.'],
  long: ['Long trainings', 'The ones of hours or days, in a machine of their own: m7a.medium, 1 processor and 4 GB. It goes on at night and at weekends, also with the server off, and costs only while it is on.', 'In the server it is one machine. In EKS it is a group, from none to several, and the machine can be larger for one training.'],
  progress: ['Trainings', 'The folder that both machines share. A long training writes here its progress, every 10 minutes, and its result. After a failure Nexus asks for it again, up to 3 times, and it goes on from there.', 'The same bucket and the same folder in EKS.'],
  folders: ['S3 Files', 'Shows each bucket as a folder, so the code of Nexus reads and writes files, on one machine or on many. What nobody used for a week stays only in S3, which costs a tenth.', 'The same folders in EKS, so no file moves that day.'],
  disk: ['Disk of the server', 'What does not need to be shared: the short trainings that are running, the pipelines that Airflow reads, its logs, and the files of MLflow. AWS copies it each day, and keeps a week.', 'In EKS these folders go to S3 too.'],
  twin: ['The standby copy', 'A copy in the other zone, always up to date. AWS changes to it if the first one fails.', 'It appears in the North Star.'],
  jobs: ['Steps of a pipeline', 'Clean, join and separate data; extract, prepare, train, score, evaluate and check. They run inside Airflow.', 'The code of people never runs here: it goes to a closed container.'],
  runner: ['Runner', 'Runs the code that people write for their models: no network, no passwords, with limits of time, memory and disk. Nexus reaches it only through the port JobRunner.', 'In AWS the same image runs as Pods of Kubernetes, behind the same port.'],
  folder: ['Folder /data', 'It has one folder for each bucket of the medallion: bronze, silver, gold and ml. Also the files and models from before it.', 'In AWS each of these folders is a bucket of S3, with the same paths.'],
  cloudfront: ['CloudFront', 'The entrance from the internet. A small free function lets in only our addresses, and a private link reaches the server.', 'In the North Star, the firewall takes over that filter.'],
  route53: ['Route 53', 'Our internet domain. Before the North Star none is needed: CloudFront gives an address.', 'It appears in the North Star, with the sign-in of the company.'],
  alb: ['Load balancer', 'Shares the people among the machines that are working. About $20 a month, also at night.', 'It appears with EKS. One server does not need it.'],
  waf: ['WAF, the firewall', 'Stops attacks and unknown addresses before they reach Nexus.', 'It must be in place before the security review and any real data.'],
  editors: ['VS Code', 'The complete VS Code in the browser, with Kiro in its terminal and without any data. Nexus reaches it only through the port Editors. On this computer it is one container; on the server, a Pod for each person, for three at once.', `In EKS there is one for each person, 8 in each machine, on machines only for VS Code. Each of those machines costs $${EDITORS} a month in the working hours. `],
  'm-editors': ['Machines of the group editors', `r6a.large, 2 processors and 16 GB, for 8 people each. $${HOUR.large.toFixed(2)} an hour with tax.`, 'None when nobody has VS Code open.'],
  'm-trainings': ['Machines of the group trainings', `m7a.medium, 1 processor and 4 GB. $${HOUR.long.toFixed(2)} an hour with tax. More people training at once means more machines, and not a queue.`, 'In the server, this group is the server itself.'],
  'm-long': ['Machines of the group long', `m7a.medium to begin with, $${HOUR.long.toFixed(2)} an hour with tax, or a larger one for one training.`, 'The machine of the long trainings, beside the server, is this same group.'],
  bronze: ['Bronze', 'Files exactly as they arrived. Never edited. Locked apart from the others, because it has the real ids.', 'Today it is a folder of this computer. In S3 it does not change on the way to the North Star.'],
  silver: ['Silver', 'Clean data: right types, no duplicates, and the ids of customers changed for codes.', 'In S3 it does not change on the way to the North Star.'],
  gold: ['Gold', 'Tables ready to use by several models, the predictions, and how good they were.', 'In S3 it does not change on the way to the North Star.'],
  ml: ['ml', 'Training sets, copies of the code, the results of each step, and the models.', 'In S3 it does not change on the way to the North Star.'],
  bedrock: ['Amazon Bedrock', 'Claude answers the assistant. It never receives records of customers.', 'Works today. Between 5 and 10 cents for each question.'],
  transcribe: ['Amazon Transcribe', 'Changes the voice into text for the assistant.', 'Works today. One cent a minute.'],
  ssm: ['Systems Manager', 'Parameter Store keeps the model and the limits of the assistant. They change without starting anything again. In AWS it also keeps the passwords, which Terraform makes and never writes anywhere else.', 'Works today, and does not change.'],
  ses: ['Amazon SES', 'Sends the code to create an account, and the invitations.', 'It does not change on the way to the North Star.'],
  codecommit: ['AWS CodeCommit', 'Keeps the code of Nexus. Later, also one repository for each project of models.', 'GitHub and Copilot around 2027, as one more adapter of the port CodeHost.'],
  codebuild: ['AWS CodeBuild', 'Runs the tests of each change.', 'In EKS it also makes the images.'],
  codepipeline: ['AWS CodePipeline', 'Takes a change that passed its tests to EKS.', 'Until then, scripts/server.sh publishes each version.'],
  ecr: ['Amazon ECR', 'Keeps the images of the containers.', 'K3s and EKS use the same images. This is what makes the move smooth.'],
  schedule: ['EventBridge', 'Turns the server on at 7:30, from Monday to Friday. The server turns itself off after 18:00, when nothing is running.', 'In EKS it turns on the group platform, and not the cluster, which is always on.'],
  budgets: ['AWS Budgets', 'Sends an email when the spending passes a limit. It warns, but it does not stop it.', 'It is created with the server.'],
  spark: ['EMR Serverless', 'Spark for very large data, paid only while it works.', 'Only when it is needed, as one more adapter of JobRunner.'],
  old: ['The old server', 'Off, but ready.', 'It is deleted when EKS has worked for some days.'],
}

// Each process, step by step: from, to, what happens. `in` says in which stages it exists.
export const PROCESSES = [
  { id: 'long', name: 'A training of days', in: [1], steps: [
    ['people', 'api', 'On Friday at 17:00 a person starts a training, and marks that it is long.'],
    ['api', 'kube', 'Nexus asks K3s for a Pod in the group long. No machine of that group is on, so the Pod waits.'],
    ['kube', 'grower', 'Every half minute, a small program of the server looks for Pods that wait for a machine.'],
    ['grower', 'long', 'It turns on the machine of the long trainings, and the training begins. The short ones of other people go on.'],
    ['long', 'progress', 'Every 10 minutes it saves its progress in S3. After a failure it goes on from there.'],
    ['schedule', 'server', 'After 18:00 the server and the database turn off, and that machine stays on.'],
    ['long', 'progress', 'The training ends, and leaves its result in the same folder. With nothing more to do, its machine turns itself off.'],
    ['schedule', 'server', 'On Monday at 7:30 the server turns on.'],
    ['progress', 'api', 'Nexus finds the result, and the person sees it.']] },
  { id: 'long', name: 'A training of days', in: [2, 3], steps: [
    ['people', 'api', 'A person starts a training, and marks that it is long.'],
    ['api', 'kube', 'Nexus asks EKS for the same Pod, in the group long. No machine of that group is on, so it waits.'],
    ['kube', 'grower', 'The autoscaler sees a Pod without a machine.'],
    ['grower', 'long', 'It adds a machine to the group long, and the training begins.'],
    ['long', 'progress', 'It saves its progress in the same bucket. If the machine fails, another one goes on from there.'],
    ['progress', 'api', 'Nexus finds the result, and the machine disappears.']] },
  { id: 'train', name: 'Make a version', in: [0], steps: [
    ['people', 'portal', 'A person writes the files of a model, in VS Code inside Nexus, and presses Train. What is not saved is saved first.'],
    ['portal', 'api', 'Nexus keeps the files exactly as they are, and checks that they have no passwords.'],
    ['api', 'runner', 'The code trains alone, without network. It never gets the ids of customers nor the test records.'],
    ['runner', 'folder', 'Nexus takes out the model and keeps it with the files that made it.'],
    ['portal', 'api', 'The person compares the trainings on validation data, and presses Make a version.'],
    ['api', 'runner', 'The model scores the test records, without their answers. Nexus measures the KPIs itself.'],
    ['api', 'portal', 'If the limits are met there is a new version, and an owner can put it in production.']] },
  { id: 'train', name: 'Make a version', in: [1, 2, 3], steps: [
    ['people', 'api', 'A person writes the files of a model, and presses Train.'],
    ['api', 'kube', 'Nexus checks that the files have no passwords, and asks Kubernetes for a Pod in the group trainings.'],
    ['kube', 'trainings', 'The code trains alone, without network. It never gets the ids of customers nor the test records.'],
    ['api', 'ml', 'Nexus takes out the model and keeps it with the files that made it.'],
    ['people', 'api', 'The person compares the trainings on validation data, and presses Make a version.'],
    ['kube', 'scores', 'The model scores the test records, without their answers. Nexus measures the KPIs itself.'],
    ['api', 'people', 'If the limits are met there is a new version, and an owner can put it in production.']] },
  { id: 'data', name: 'Upload data', in: [1, 2, 3], steps: [
    ['people', 'api', 'A person uploads a CSV or Parquet file in the Data tab.'],
    ['api', 'bronze', 'It is kept exactly as it arrived. A file that does not open, or that is already there, is refused.'],
    ['api', 'airflow', 'Nexus starts the pipeline that cleans it.'],
    ['bronze', 'airflow', 'Airflow reads the file and checks columns, types, repeated rows and ranges.'],
    ['airflow', 'silver', 'Good rows go to silver, with the ids changed for codes. Bad rows go to quarantine.'],
    ['airflow', 'gold', 'A second pipeline joins clean tables into one that is ready to use.'],
    ['airflow', 'api', 'Nexus notes the new versions, and the person sees them in the Data tab.']] },
  { id: 'data', name: 'Upload data', in: [0], steps: [
    ['people', 'portal', 'A person uploads a CSV or Parquet file in the Data tab.'],
    ['portal', 'api', 'The portal sends it to the API.'],
    ['api', 'airflow', 'Nexus keeps it in bronze exactly as it arrived, and starts the pipeline that cleans it.'],
    ['airflow', 'jobs', 'The steps check columns, types, repeated rows and ranges, and then join the clean tables.'],
    ['jobs', 'folder', 'Good rows go to silver, with the ids changed for codes, and then to gold. Bad rows go to quarantine.'],
    ['airflow', 'api', 'Nexus notes the new versions, and the person sees them in the Data tab.']] },
  { id: 'write', name: 'Write a model', in: [2, 3], steps: [
    ['people', 'editors', 'A person opens VS Code in the browser. Their own Pod starts, in the group editors.'],
    ['editors', 'api', 'The files are saved in Nexus.'],
    ['people', 'api', 'They press Train, in Nexus, beside the code.'],
    ['api', 'kube', 'Nexus asks for a Pod in the group trainings.'],
    ['kube', 'trainings', 'The code trains without network, and without VS Code losing its machine.'],
    ['trainings', 'api', 'The results appear in Nexus, beside the code, on validation records only.']] },
  { id: 'score', name: 'Score every day', in: [1, 2, 3], steps: [
    ['schedule', 'server', 'EventBridge turns Nexus on at 7:30, and the pipelines of the day begin.'],
    ['airflow', 'gold', 'The steps join the new data in gold.'],
    ['api', 'kube', 'Nexus sees a new version of the data, and asks for the scores of every customer.'],
    ['kube', 'scores', 'The version in production scores them, without network.'],
    ['api', 'gold', 'The predictions are written in gold.']] },
  { id: 'sample', name: 'Run a pipeline', in: [0], steps: [
    ['people', 'portal', 'A person opens a pipeline in the portal and presses Run.'],
    ['portal', 'api', 'The portal asks the API.'],
    ['api', 'airflow', 'Nexus checks the permission and starts the run through PipelineEngine.'],
    ['airflow', 'jobs', 'Airflow runs the steps one after another: extract, prepare, train, score, evaluate, check.'],
    ['jobs', 'folder', 'Each step writes its result in the folder /data.'],
    ['airflow', 'mlflow', 'MLflow records the training and the version.'],
    ['airflow', 'api', 'Nexus reads the result and shows the KPIs, charts and maps.']] },
  { id: 'ask', name: 'Ask the assistant', in: [0, 1, 2, 3], steps: [
    ['people', 'api', 'A person asks a question, written or spoken.'],
    ['api', 'transcribe', 'If it was spoken, Transcribe changes it into text.'],
    ['api', 'ssm', 'Nexus reads which model to use and the daily limit.'],
    ['api', 'bedrock', 'Claude receives the question and facts of the project. Never records of customers.'],
    ['api', 'db', 'Its tools read only what this person may see.'],
    ['api', 'people', 'The answer appears. Any change it proposes waits for the person to confirm.']] },
  { id: 'deploy', name: 'Update Nexus', in: [1], steps: [
    ['codecommit', 'codebuild', 'A change arrives. CodeBuild runs every test.'],
    ['codebuild', 'ecr', 'When it is merged, a person runs scripts/server.sh publish. It makes the images of that commit and keeps them in ECR. It refuses while something is running.'],
    ['ecr', 'server', 'The server starts again with them, and K3s uses the new image for the next training.']] },
  { id: 'deploy', name: 'Update Nexus', in: [2, 3], steps: [
    ['codecommit', 'codebuild', 'A change arrives. CodeBuild runs every test.'],
    ['codebuild', 'ecr', 'If they pass, it makes the images and keeps them in ECR.'],
    ['codepipeline', 'server', 'CodePipeline delivers the new images.'],
    ['ecr', 'server', 'Nexus starts again with them. K3s and EKS use the same images.']] },
]
