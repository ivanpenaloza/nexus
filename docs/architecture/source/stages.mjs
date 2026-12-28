// The architecture in six stages, from this computer to the North Star. Every part keeps its id
// and, when it can, its place, so the page can show what moves.
const W = 176
const H = 64
const card = (icon, id, x, y, t, s, o = {}) => ({ id, k: 'card', icon, x, y, w: W, h: H, t, s, ...o })
const area = (id, x, y, w, h, t, o = {}) => ({ id, k: 'area', x, y, w, h, t, ...o })

export const STAGES = [
  { id: 'today', name: 'Today', file: '01-architecture-today', title: 'Today: everything on one computer',
    claim: 'Nexus runs in Docker Compose on one computer. AWS gives only the AI, the voice, the settings and the repository.',
    cost: '$0 of servers', note: 'Only the assistant costs money, by question.',
    changes: ['The portal, the API, MLflow, Airflow and the database are containers on this computer.', 'Models are made in Nexus: files, trainings, versions and scores. Their code runs alone, in a container without network.', 'If this computer stops, everything stops.'],
    needs: 'Nothing. It works now.', back: 'It stays available in every later stage, to develop and test.' },
  { id: 'demo', name: 'Demonstration', file: '02-architecture-demonstration', title: 'Demonstration: one server of 16 GB in AWS',
    claim: 'One normal server holds Nexus in Docker Compose and a small Kubernetes (k3s) for editors and trainings.',
    cost: '$78.30 a month', note: 'Everything included: server, storage, tests, assistant and tax.',
    changes: ['The same Docker Compose moves to one server, r6a.large, on about 253 hours a month.', 'k3s runs inside that server. It holds VS Code in the browser, the checks and the trainings.', 'Files go from a folder to four S3 buckets: bronze, silver, gold and ml.', 'Up to 3 people with the editor open, and one training. Only invented data.'],
    needs: 'Steps 2 to 11 of the plan, a spending alert, an internet domain, and your yes to the Terraform plan.', back: 'Turn the server off. Nexus still works on the computer, and only the disks, files and domain are paid.' },
  { id: 'rehearsal', name: 'EKS rehearsal', file: '03-architecture-rehearsal', title: 'Rehearsal: EKS for one day, next to the server',
    claim: 'A small EKS cluster runs the same training and the same safety tests for 8 hours, and is deleted.',
    cost: '$2.42, once', note: 'For 8 hours, with tax. The demonstration goes on as before.',
    changes: ['A small EKS cluster is created next to the server. Nobody uses it yet.', 'The same images, the same training and the same safety tests run there.', 'What had to change is written down, and the cluster is deleted the same day.'],
    needs: 'The demonstration working, with its files in S3, and your yes.', back: 'Delete the cluster. Nothing depends on it.' },
  { id: 'database', name: 'Database moves', file: '04-architecture-database', title: 'First move: the database leaves the server',
    claim: 'PostgreSQL managed by AWS replaces the container. Nexus, MLflow and Airflow only change its address.',
    cost: 'Not priced yet', note: 'From here on, the move has its own plan, price and approval.',
    changes: ['The three databases (Nexus, MLflow, Airflow) are copied to PostgreSQL managed by AWS.', 'The programs stay where they are and only change the address of the database.', 'From now on, losing the server does not lose the data.'],
    needs: 'A group of people who depend on Nexus, and the approval of the move.', back: 'Point the programs to the container again, with the last copy.' },
  { id: 'platform', name: 'Platform moves', file: '05-architecture-platform', title: 'Second move: Nexus goes into EKS',
    claim: 'Nexus, MLflow, Airflow, the editors and the trainings run in EKS. The old server waits some days.',
    cost: 'Not priced yet', note: 'The largest piece of work of the whole path.',
    changes: ['The Kubernetes setup of Nexus, MLflow and Airflow is written. Until here they used Docker Compose.', 'Editors and trainings move with little work: they already ran in Kubernetes.', 'A load balancer receives people. The address changes to EKS after a short pause.', 'The old server stays off, but ready, for some days.'],
    needs: 'The rehearsal passed, and a quiet time for the change.', back: 'Turn on the old server and give the address back to it.' },
  { id: 'north', name: 'North Star', file: '06-architecture-north-star', title: 'North Star: Kubernetes in two zones, that grows with people',
    claim: 'Groups of machines grow with the work and go down to zero. The database is duplicated in a second zone.',
    cost: 'From $659 a month', note: 'With 10 people, before tax and without the assistant.',
    changes: ['Groups of machines for editors, trainings and overnight work: from zero to many.', 'A second zone: if one fails, the other continues, and the database has a standby copy.', 'The firewall and the security review come before any real data.', 'Real data only after compliance agrees. Spark is added when it is needed.'],
    needs: 'The security review, the agreement of compliance, and two people who look after Kubernetes.', back: 'Real data enters last, so every step before it can still be undone.' },
]

/** Every line goes from the right side of a card to the left side of the next one, in its own lane. */
export function stage(i) {
  const S = STAGES[i]
  const eks = i >= 4
  const dx = eks ? 210 : 0 // room for the load balancer
  const [A, B, C] = [412 + dx, 648 + dx, 884 + dx] // the three columns inside the server
  const [L, R] = [1164 + dx, 1366 + dx] // the two columns of services
  const [lane1, lane2, out] = [618 + dx, 854 + dx, 1120 + dx]
  const bottom = i < 2 ? 806 : 896
  const groups = []
  const nodes = []
  const edges = []
  const wire = (a, b, o = {}) => edges.push({ a, b, d: 'rl', wire: 1, ...o })
  const box = (id, y, t) => groups.push(area(id, L - 14, y, 406, 182, t))

  groups.push(i ? area('cloud', 156, 14, 1420 + dx, bottom - 14, 'AWS Cloud', { fill: '#ffffff', line: '#242f3e', icon: 'g_cloud' }) : area('cloud', 1104, 14, 472, bottom - 14, 'AWS Cloud', { fill: '#ffffff', line: '#242f3e', icon: 'g_cloud' }))
  if (i) groups.push(area('vpc', 376, 58, 716 + dx, bottom - 70, 'VPC: private network', { fill: '#faf7ff', line: '#8c4fff', ink: '#6a35d0', icon: 'g_vpc' }))
  groups.push(i ? area('server', 392 + dx, 94, 688, 666, !eks ? 'One server, r6a.large: 2 processors, 16 GB' : i === 5 ? 'Amazon EKS, in two zones' : 'Amazon EKS', { fill: '#fff8f0', line: '#ed7100', ink: '#a34d00', icon: eks ? 'eks' : 'g_ec2' })
    : area('server', 160, 94, 920, 666, 'This computer', { fill: '#f8f9fa' }))
  groups.push(area('compose', i ? A - 10 : 172, 130, i ? 668 : 898, 274, eks ? 'Platform, always on' : 'Docker Compose', { fill: '#ffffff', dash: 1 }))
  if (i) groups.push(area('k3s', B - 16, 420, 438, 280, !eks ? 'Small Kubernetes (k3s)' : i === 5 ? 'From zero to many' : 'Editors and trainings', { fill: '#ffffff', dash: 1 }))

  nodes.push(card('users', 'people', 14, 268, 'People', 'Browser', { w: 124 }))
  const program = eks ? 'Pods' : 'Container'
  nodes.push(card('box', 'api', A, 268, 'Nexus API', program), card('box', 'airflow', B, 212, 'Airflow', eks ? program : '3 containers'), card('box', 'mlflow', C, 212, 'MLflow', program))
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
    const many = i === 5 ? ', 0 to many' : ''
    nodes.push(card('cloudfront', 'cloudfront', 172, 268, 'CloudFront', i < 4 ? 'Only our addresses' : 'Entrance'), card('route53', 'route53', 172, i === 5 ? 52 : 130, 'Route 53', 'Our domain'), card('s3', 'web', 172, 406, 'Portal', 'S3 bucket'),
      card('box', 'checks', C, 456, i === 5 ? 'Checks and overnight' : 'Checks', 'No network'), card('box', 'trainings', C, 536, 'Trainings' + many, 'No network'), card('box', 'editors', B, 616, 'Editors' + many, 'VS Code'))
    wire('people', 'cloudfront')
    wire('cloudfront', 'web', { d: 'bt' })
    if (i === 5) {
      nodes.push(card('waf', 'waf', 172, 160, 'WAF', 'Firewall'))
      wire('route53', 'waf', { d: 'bt' })
      wire('waf', 'cloudfront', { d: 'bt' })
    } else wire('route53', 'cloudfront', { d: 'bt' })
    if (eks) nodes.push(card('elb', 'alb', 396, 268, 'Load balancer', 'Private'))
    const door = eks ? 'alb' : 'cloudfront'
    if (eks) wire('cloudfront', 'alb')
    wire(door, 'api')
    wire(door, 'editors', { m: eks ? 587 : 364 })
    wire('api', 'editors', { m: lane1 })
    wire('airflow', 'checks', { m: lane2 })
    wire('airflow', 'trainings', { m: lane2 })

    box('files', 94, 'Files: Amazon S3')
    nodes.push(card('s3', 'bronze', L, 124, 'Bronze', 'S3 bucket'), card('s3', 'silver', R, 124, 'Silver', 'S3 bucket'), card('s3', 'gold', L, 200, 'Gold', 'S3 bucket'), card('s3', 'ml', R, 200, 'ml', 'S3 bucket'))
    wire('api', 'files', { m: 0, via: [[lane1, 300], [lane1, 168], [L - 14, 168]], to: 168 - 185 })
    wire('airflow', 'files', { via: [[lane2, 244], [lane2, 188], [L - 14, 188]], to: 188 - 185 })
  }

  if (i < 3) nodes.push(card('box', 'db', C, 324, 'PostgreSQL', i ? 'Copied to S3 daily' : 'Container'))
  else nodes.push(card('rds', 'db', B, 794, 'PostgreSQL', i === 5 ? 'RDS, zone a' : 'Amazon RDS'))
  wire('api', 'db', { m: i < 3 ? lane1 : lane1 - 8 })
  if (i === 5) { nodes.push(card('rds', 'twin', C, 794, 'Standby copy', 'RDS, zone b')); wire('db', 'twin') }
  if (i === 4) nodes.push(card('ec2', 'old', C, 794, 'Old server, off', 'Kept some days', { ghost: 1 }))
  if (i && !eks) nodes.push(card('ebs', 'disks', A, 456, 'Disks, 70 GB', 'EBS volumes'))

  box('ai', 290, 'Assistant and mail')
  nodes.push(card('bedrock', 'bedrock', L, 320, 'Bedrock', 'Claude'), card('transcribe', 'transcribe', R, 320, 'Transcribe', 'Voice to text'), card('ssm', 'ssm', L, 396, 'Parameter Store', 'Settings'), card('ses', 'ses', R, 396, 'SES', i ? 'Mail' : 'Built, not on', { ghost: !i }))
  wire('api', 'ai', { via: [[out, 300], [out, 352], [L - 14, 352]], to: 352 - 381 })

  box('code', 486, 'Code and images')
  nodes.push(card('codecommit', 'codecommit', L, 592, 'CodeCommit', 'Repositories'), card('codebuild', 'codebuild', R, 592, 'CodeBuild', 'Tests, images'))
  wire('codecommit', 'codebuild')
  if (i) {
    nodes.push(card('codepipeline', 'codepipeline', L, 516, 'CodePipeline', 'Deploys'), card('ecr', 'ecr', R, 516, 'ECR', 'Images'))
    wire('codebuild', 'ecr', { d: 'tb' })
    wire('ecr', 'codepipeline', { d: 'lr' })
    wire('codepipeline', 'server', { d: 'lr', to: 548 - 427 })
    wire('editors', 'codecommit', { m: out })
    groups.push(area('operate', L - 14, 682, 406, eks ? 106 : 106, eks ? 'Warn and grow' : 'Turn on and warn'))
    if (!eks) { nodes.push(card('eventbridge', 'schedule', L, 712, 'EventBridge', 'Turns it on')); wire('schedule', 'server', { d: 'lr', to: 744 - 427 }) }
    nodes.push(card('budgets', 'budgets', eks ? L : R, 712, 'Budgets', 'Spending alert'))
    if (i === 5) nodes.push(card('emr', 'spark', R, 712, 'EMR Serverless', 'Spark, if needed', { st: 'later' }))
  }
  if (i === 2) {
    groups.push(area('test', 392, 768, 688, 108, 'EKS for 8 hours, next to the server', { fill: '#fff8f0', line: '#ed7100', ink: '#a34d00', dash: 1 }))
    nodes.push(card('eks', 'eks', A, 798, 'Small cluster', 'Amazon EKS'), card('box', 'test1', B, 798, 'Same training', 'Same image'), card('box', 'test2', C, 798, 'Same safety tests', 'Then deleted'))
    wire('eks', 'test1')
    wire('test1', 'test2')
    wire('test', 'files', { m: 1106, to: 262 - 185 })
    wire('test', 'code', { m: 1106, to: 502 - 577 })
  }

  const before = i ? new Set(stage(i - 1).nodes.map((n) => n.id)) : null
  if (before) for (const n of nodes) if (!before.has(n.id) && !n.st && n.id !== 'web') n.st = 'new'
  const mark = (ids, st) => { for (const n of nodes) if (ids.includes(n.id)) n.st = st }
  if (i === 1) mark(['api', 'airflow', 'mlflow', 'db', 'web'], 'moved')
  if (i === 3) mark(['db'], 'new')
  if (i === 4) mark(['api', 'airflow', 'mlflow', 'editors', 'trainings', 'checks'], 'moved')
  return { id: S.file, title: S.title, claim: S.claim, canvas: 1, w: 1590 + dx, h: bottom + 14, groups, nodes, edges }
}

// What each part is, and what happens to it on the way. `move` is shown under the first text.
export const PARTS = {
  people: ['People', 'They work only in Nexus. MLflow, Airflow and Kubernetes stay behind it.', 'The address they open changes when Nexus goes to AWS, and again when it goes into EKS.'],
  portal: ['Portal', 'The web screens, in React. Today a container serves them.', 'In AWS they are plain files in S3, so this container disappears.'],
  web: ['S3: portal', 'The screens of Nexus as plain files. They open even when the server is off.', 'It stays the same until the North Star.'],
  api: ['API', 'Python and FastAPI. It knows who may do what, and it is the only one that decides the stage of a version.', 'The same image in every stage. Its Kubernetes setup is written when the platform moves.'],
  airflow: ['Airflow', 'Runs the steps of each pipeline, in order. Nexus reaches it only through the port PipelineEngine.', 'From the demonstration on, it does not train by itself: it asks Kubernetes, through the port JobRunner.'],
  mlflow: ['MLflow', 'Records how each version was made, and keeps the model files of XGBoost. It never receives records of customers.', 'The same image in every stage.'],
  db: ['PostgreSQL', 'Three databases: Nexus, MLflow and Airflow.', 'It is the first thing that leaves the server, because it is the one that must not be lost.'],
  disks: ['Disks (EBS)', '70 GB for the system, the database and the files of the editors.', 'They disappear with the server. The files that matter are already in S3.'],
  twin: ['The standby copy', 'A copy in the other zone, always up to date. AWS changes to it if the first one fails.', 'It appears in the North Star.'],
  jobs: ['Steps of a pipeline', 'Clean, join and separate data; extract, prepare, train, score, evaluate and check. Today they run inside Airflow.', 'The code of people will never run here: it goes to closed containers in Kubernetes.'],
  runner: ['Runner', 'Runs the code that people write for their models: no network, no passwords, with limits of time, memory and disk. Nexus reaches it only through the port JobRunner.', 'The containers of Kubernetes take its place, behind the same port.'],
  folder: ['Folder /data', 'It has one folder for each bucket of the medallion: bronze, silver, gold and ml. Also the files and models from before it.', 'Its folders become four S3 buckets with the same paths. Old files do not move and keep working.'],
  cloudfront: ['CloudFront', 'The entrance from the internet. A small free function lets in only our addresses.', 'In the North Star, the firewall takes over that filter.'],
  route53: ['Route 53', 'Our internet domain. The browser editor needs it, because each person gets a different address.', 'It stays the same until the North Star.'],
  alb: ['Load balancer', 'Shares the people among the machines that are working.', 'It appears with EKS. With one server it is not needed, if the private link of CloudFront works.'],
  waf: ['WAF, the firewall', 'Stops attacks and unknown addresses before they reach Nexus.', 'It must be in place before the security review and any real data.'],
  eks: ['Amazon EKS', 'Kubernetes with its central part looked after by AWS, for $73 a month plus the machines.', 'One day of rehearsal first. Then it receives the platform.'],
  editors: ['VS Code', 'The complete VS Code in the browser, with Kiro in its terminal and without any data. Nexus reaches it only through the port Editors. Today it is one container for this computer; on the server, one per person, that turns off after 30 minutes without use.', 'From k3s to EKS with little work. In the North Star, its machines go down to zero at night.'],
  checks: ['Checks and overnight work', 'The code of people is checked in a closed container before it trains. Long pipelines run at night.', 'In the North Star, overnight work has its own group of machines.'],
  trainings: ['Trainings', 'Each one is a closed container: no network, no passwords, 2.5 GB and one processor. A trusted step brings its files and takes out the result.', 'The same containers go from k3s to EKS. There, many can run at once.'],
  bronze: ['Bronze', 'Files exactly as they arrived. Never edited. Locked apart from the others, because it has the real ids.', 'Today it is a folder of this computer. In S3 it does not change on the way to the North Star.'],
  silver: ['Silver', 'Clean data: right types, no duplicates, and the ids of customers changed for codes.', 'In S3 it does not change on the way to the North Star.'],
  gold: ['Gold', 'Tables ready to use by several models, the predictions, and how good they were.', 'In S3 it does not change on the way to the North Star.'],
  ml: ['ml', 'Training sets, copies of the code, results of each step, and the model files that MLflow writes.', 'In S3 it does not change on the way to the North Star.'],
  bedrock: ['Amazon Bedrock', 'Claude answers the assistant. It never receives records of customers.', 'Works today. About 10 cents for each question.'],
  transcribe: ['Amazon Transcribe', 'Changes the voice into text for the assistant.', 'Works today. One cent a minute.'],
  ssm: ['Systems Manager', 'Parameter Store keeps the model and the limits of the assistant. They change without starting anything again.', 'Works today, and does not change.'],
  ses: ['Amazon SES', 'Sends the code to log in and the invitations.', 'The code is ready. It is turned on with the demonstration.'],
  codecommit: ['AWS CodeCommit', 'Keeps the code of Nexus. Later, also one repository for each project of models.', 'GitHub and Copilot around 2027, as one more adapter of the port CodeHost.'],
  codebuild: ['AWS CodeBuild', 'Runs the tests of each change and builds the images.', 'The same until the North Star.'],
  codepipeline: ['AWS CodePipeline', 'Takes a change that passed its tests to the server.', 'Later it delivers to EKS.'],
  ecr: ['Amazon ECR', 'Keeps the images of the containers.', 'k3s and EKS use the same images. This is what makes the move smooth.'],
  schedule: ['EventBridge', 'Turns the server on in working hours, and when a pipeline needs it.', 'It is not needed when the platform is always on.'],
  budgets: ['AWS Budgets', 'Sends an email when the spending passes a limit. It warns, but it does not stop it.', 'It is created first, before any server.'],
  spark: ['EMR Serverless', 'Spark for very large data, paid only while it works.', 'Only when it is needed, as one more adapter of JobRunner.'],
  old: ['The old server', 'Off, but ready.', 'It is deleted when EKS has worked for some days.'],
  test1: ['The same training', 'The training that passed in k3s, with the same image and a copy of the files.', 'It shows whether the move works, long before anyone depends on it.'],
  test2: ['The same safety tests', 'No network, no passwords, only its own files. In EKS the network rules must be turned on, so this test matters most.', 'Everything is deleted the same day.'],
}

// Each process, step by step: from, to, what happens. `in` says in which stages it exists.
export const PROCESSES = [
  { id: 'train', name: 'Make a version', in: [0], steps: [
    ['people', 'portal', 'A person writes the files of a model, in VS Code inside Nexus, and presses Train. What is not saved is saved first.'],
    ['portal', 'api', 'Nexus keeps the files exactly as they are, and checks that they have no passwords.'],
    ['api', 'runner', 'The code trains alone, without network. It never gets the ids of customers nor the test records.'],
    ['runner', 'folder', 'Nexus takes out the model and keeps it with the files that made it.'],
    ['portal', 'api', 'The person compares the trainings on validation data, and presses Make a version.'],
    ['api', 'runner', 'The model scores the test records, without their answers. Nexus measures the KPIs itself.'],
    ['api', 'portal', 'If the limits are met there is a new version, and an owner can put it in production.']] },
  { id: 'train', name: 'Make a version', in: [1, 3, 4, 5], steps: [
    ['people', 'api', 'A person presses Make a version, in the portal, beside VS Code.'],
    ['api', 'airflow', 'Nexus checks that the person may do it, and starts the Train pipeline.'],
    ['gold', 'airflow', 'Airflow reads the exact version of the data that the model asks for.'],
    ['airflow', 'ml', 'It writes the training set: train, validation and test. No customer is in two parts.'],
    ['airflow', 'checks', 'The code is checked in a closed container. If it fails, it stops here and says how to fix it.'],
    ['airflow', 'trainings', 'The training starts in its own container. It never sees the test records.'],
    ['trainings', 'ml', 'A trusted step takes out the result. The training itself has no way to the network.'],
    ['airflow', 'mlflow', 'MLflow records the data, the commit, the libraries and the KPIs, and keeps the model file.'],
    ['airflow', 'api', 'If the KPIs are within the limits, Nexus registers the version.'],
    ['api', 'people', 'Another person must approve it before it goes to production.']] },
  { id: 'data', name: 'Upload data', in: [1, 3, 4, 5], steps: [
    ['people', 'api', 'A person uploads a CSV or Parquet file.'],
    ['api', 'bronze', 'It is kept exactly as it arrived. A file that does not open, or that is already there, is refused.'],
    ['api', 'airflow', 'Nexus starts the Clean pipeline.'],
    ['bronze', 'airflow', 'Airflow reads the file and checks columns, types, duplicates and ranges.'],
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
  { id: 'write', name: 'Write a model', in: [1, 3, 4, 5], steps: [
    ['people', 'editors', 'A person opens VS Code in the browser. Their own container starts.'],
    ['editors', 'codecommit', 'The code is saved in the repository of the project.'],
    ['people', 'api', 'They press Train, in Nexus, beside the code.'],
    ['api', 'airflow', 'Nexus starts a trial, which makes no version.'],
    ['airflow', 'trainings', 'The code trains in a closed container.'],
    ['airflow', 'api', 'The results appear in Nexus, beside the code, on validation records only.']] },
  { id: 'score', name: 'Score every day', in: [1, 3], steps: [
    ['schedule', 'api', 'EventBridge turns the server on, if it is off.'],
    ['gold', 'airflow', 'Airflow reads the new data and the version in production.'],
    ['airflow', 'trainings', 'The model scores the records in a closed container.'],
    ['airflow', 'gold', 'The predictions are written in gold.'],
    ['airflow', 'api', 'When the outcomes arrive, Nexus compares them with the predictions.']] },
  { id: 'score', name: 'Score every day', in: [4, 5], steps: [
    ['gold', 'airflow', 'At its hour, Airflow reads the new data and the version in production.'],
    ['airflow', 'trainings', 'The model scores the records in a closed container. If there is no machine free, one is added.'],
    ['airflow', 'gold', 'The predictions are written in gold.'],
    ['airflow', 'api', 'When the outcomes arrive, Nexus compares them with the predictions.']] },
  { id: 'sample', name: 'Run a pipeline', in: [0], steps: [
    ['people', 'portal', 'A person opens a pipeline in the portal and presses Run.'],
    ['portal', 'api', 'The portal asks the API.'],
    ['api', 'airflow', 'Nexus checks the permission and starts the run through PipelineEngine.'],
    ['airflow', 'jobs', 'Airflow runs the steps one after another: extract, prepare, train, score, evaluate, check.'],
    ['jobs', 'folder', 'Each step writes its result in the folder /data.'],
    ['airflow', 'mlflow', 'MLflow records the training and the version.'],
    ['airflow', 'api', 'Nexus reads the result and shows the KPIs, charts and maps.']] },
  { id: 'rehearse', name: 'The rehearsal', in: [2], steps: [
    ['ecr', 'eks', 'The small cluster takes the same images that the server uses.'],
    ['gold', 'test1', 'It reads a copy of the files and runs the same training.'],
    ['test1', 'test2', 'It runs the same safety tests: no network, no passwords, only its own files.'],
    ['test1', 'ml', 'Its KPIs are written and compared with those of the server. They must be the same, within the tolerance.'],
    ['eks', 'test2', 'Everything is deleted the same day. Left running, it would cost $7.26 a day.']] },
  { id: 'ask', name: 'Ask the assistant', in: [0, 1, 2, 3, 4, 5], steps: [
    ['people', 'api', 'A person asks a question, written or spoken.'],
    ['api', 'transcribe', 'If it was spoken, Transcribe changes it into text.'],
    ['api', 'ssm', 'Nexus reads which model to use and the daily limit.'],
    ['api', 'bedrock', 'Claude receives the question and facts of the project. Never records of customers.'],
    ['api', 'db', 'Its tools read only what this person may see.'],
    ['api', 'people', 'The answer appears. Any change it proposes waits for the person to confirm.']] },
  { id: 'deploy', name: 'Update Nexus', in: [1, 3, 4, 5], steps: [
    ['codecommit', 'codebuild', 'A change arrives. CodeBuild runs every test.'],
    ['codebuild', 'ecr', 'If they pass, it builds the images and keeps them in ECR.'],
    ['codepipeline', 'api', 'CodePipeline delivers the new images.'],
    ['ecr', 'api', 'Nexus starts again with them. The same images serve k3s and EKS.']] },
]
