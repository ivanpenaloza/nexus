// The UML diagrams, the data and the way to the North Star. "new" means that it does not exist today.
import { dollars } from './costs.mjs'
import { sequence } from './render.mjs'

const N = 'new'
const comp = (id, x, y, w, h, t, s, st) => ({ id, k: 'comp', x, y, w, h, t, s, st })
const art = (id, x, y, w, h, t, s, st, kind) => ({ id, k: 'artifact', x, y, w, h, t, s, st, kind })
const cube = (id, x, y, w, h, kind, t, o = {}) => ({ id, k: 'node3d', x, y, w, h, kind, t, ...o })

function components() {
  const rows = [
    ['PipelineEngine', 'AirflowEngine', 'Airflow', 'pipelines'], ['Tracker', 'MlflowTracker', 'MLflow', 'models'],
    ['RunSource', 'MlflowRuns', 'MLflow', 'models'], ['ChatModel', 'BedrockModel', 'Amazon Bedrock', 'assistant'],
    ['SpeechToText', 'Transcribe', 'Amazon Transcribe', 'assistant'], ['ChoiceSource', 'ParameterStore', 'Parameter Store', 'assistant'],
    ['Mailer', 'SesMailer', 'Amazon SES', 'access'], ['CodeHost', 'CodeCommit, folder', 'AWS CodeCommit', 'code', N],
    ['Editors', 'OneEditor', 'VS Code, later EKS', 'code'],
    ['JobRunner', 'FolderJobs', 'Runner, later k3s', 'blocks'], ['Environments', 'Image builder', 'Amazon ECR', 'blocks', N],
    ['Files, in lake.py', 'S3, local folder', 'Amazon S3', 'blocks', N]]
  const y = (i) => 86 + i * 78 + (i > 8 ? 56 : 0)
  const nodes = [
    comp('portal', 30, 86, 180, 74, 'Portal', 'React'), comp('shared', 30, 200, 180, 74, 'Shared pages', 'only read'),
    comp('ext', 30, 314, 180, 84, 'Nexus extension', 'in VS Code, later also in the one of each computer'), comp('sql', 30, 610, 180, 74, 'PostgreSQL', 'three databases'),
    comp('kpi', 30, 850, 180, 84, 'KPI engine', 'one file for each KPI'),
    { id: 'rest', k: 'port', x: 262, y: 229, w: 16, h: 16, t: 'REST' },
    comp('pipelines', 350, y(0) - 6, 230, 66, 'Pipelines', ''), comp('models', 350, y(1) + 4, 230, 124, 'Models, evaluations, comparisons, maps', ''),
    comp('assistant', 350, y(3) + 4, 230, 202, 'Assistant', 'four agents, only what the person may see'), comp('access', 350, y(6) - 4, 230, 66, 'Access and sharing', ''),
    comp('code', 350, y(7) + 4, 230, 124, 'Files of models, and later repositories', ''),
    comp('blocks', 330, y(9) - 6, 270, 224, 'Blocks', 'the steps of a pipeline. Airflow runs them; the code of people goes to JobRunner')]
  const edges = [{ a: 'portal', b: 'rest', d: 'rl', end: 'socket', m: 234 }, { a: 'shared', b: 'rest', d: 'rl', end: 'socket', m: 234 }, { a: 'ext', b: 'rest', d: 'rl', end: 'socket', m: 234 },
    { a: 'api', b: 'rest', d: 'lr', fo: 237 - 40 - 382, end: 'none' }, { a: 'api', b: 'sql', d: 'lr', fo: 647 - 422, t: 'SQL' }, { a: 'blocks', b: 'kpi', d: 'lr', t: '«use»', dash: 1, end: 'open', fo: 892 - y(9) - 106 }, { a: 'api', b: 'kpi', d: 'lr', dash: 1, end: 'open', fo: 740 - 422, to: -14, m: 290, t: '«use»', ly: 820, lx: 290 }]
  rows.forEach(([port, adapter, tool, from, st], i) => {
    nodes.push({ id: `p${i}`, k: 'port', x: 716, y: y(i) + 19, w: 16, h: 16, t: port }, comp(`a${i}`, 850, y(i) - 4, 190, 62, adapter, '', st), comp(`t${i}`, 1110, y(i) - 4, 180, 62, tool, ''))
    const box = nodes.find((n) => n.id === from)
    edges.push({ a: from, b: `p${i}`, d: 'rl', end: 'socket', fo: y(i) + 27 - box.y - box.h / 2 }, { a: `a${i}`, b: `p${i}`, d: 'lr', end: 'none' }, { a: `a${i}`, b: `t${i}`, d: 'rl' })
  })
  return { id: '07-components', title: 'Components, with their ports and adapters', notation: 'UML component diagram',
    claim: 'Nexus reaches every outside tool only through a port (the ball). Changing k3s for EKS changes one adapter, not Nexus.',
    w: 1320, h: 1074, nodes, edges, groups: [
      { id: 'api', k: 'plain', x: 320, y: 40, w: 290, h: 764, t: 'Nexus API' }, { id: 'c1', k: 'soft', x: 662, y: 40, w: 124, h: 1016, t: 'Ports' },
      { id: 'c2', k: 'soft', x: 830, y: 40, w: 230, h: 1016, t: 'Adapters' }, { id: 'c3', k: 'soft', x: 1090, y: 40, w: 218, h: 1016, t: 'Outside tools' }] }
}

const services = (x, y0, list) => list.map(([id, icon, t, h = 62], i) => cube(id, x, y0 + i * 88, 214, h, 'AWS service', t, { icon }))

function deployServer() {
  const groups = [cube('pc', 26, 90, 220, 142, 'device', 'Computer of a person'), cube('cf', 306, 90, 200, 142, 'AWS service', 'CloudFront', { icon: 'cloudfront' }), cube('web', 306, 330, 200, 142, 'AWS service', 'S3: portal', { icon: 's3' }),
    cube('ec2', 570, 90, 470, 510, 'device', 'EC2 r6a.large, 2 processors, 16 GB', { icon: 'ec2' }),
    cube('compose', 590, 162, 200, 414, 'execution environment', 'Docker Compose', { inner: 1 }), cube('linux', 816, 162, 200, 414, 'execution environment', 'Amazon Linux', { inner: 1 }),
    cube('rds', 570, 650, 470, 74, 'AWS service', 'RDS: PostgreSQL 16, three databases', { icon: 'rds' }),
    ...services(1096, 90, [['bed', 'bedrock', 'Bedrock'], ['tra', 'transcribe', 'Transcribe'], ['ssm', 'ssm', 'Parameter Store'], ['ses', 'ses', 'SES'], ['ecr', 'ecr', 'ECR'], ['ev', 'eventbridge', 'EventBridge']])]
  const nodes = [art('browser', 42, 144, 188, 66, 'Browser', 'opens the portal'),
    art('fn', 322, 148, 168, 66, 'Filter', 'only our addresses'), art('files', 322, 388, 168, 66, 'Screens', 'plain files'),
    art('api', 606, 216, 168, 62, 'nexus-api', 'port 80'), art('air', 606, 294, 168, 94, 'nexus-airflow', 'three containers: api, scheduler, reader'), art('mlf', 606, 404, 168, 62, 'nexus-mlflow', 'port 5000'), art('run', 606, 482, 168, 78, 'nexus-runner', '4 GB, no network, no passwords'),
    art('on', 832, 216, 168, 78, 'nexus.service', 'starts the containers', undefined, 'service'), art('sleep', 832, 310, 168, 110, 'nexus-sleep', 'turns off after 18:00, only when nothing is running', undefined, 'timer'), art('disk', 832, 436, 168, 124, 'Data disk, 20 GB', 'bronze, silver, gold and ml. Copied each day', undefined, 'volume')]
  return { id: '08-deployment-server', title: 'Deployment of the first server', notation: 'UML deployment diagram with AWS icons',
    claim: 'Its code is in infra/terraform/stacks/server and deploy/server. If the machine fails, Nexus stops until another one starts, so only invented data goes there.', w: 1330, h: 750, groups, nodes,
    edges: [{ a: 'pc', b: 'cf', d: 'rl', t: 'HTTPS' }, { a: 'cf', b: 'web', d: 'bt' }, { a: 'cf', b: 'ec2', d: 'rl', to: 161 - 345, t: 'private' }, { a: 'ec2', b: 'rds', d: 'bt', t: 'TLS' },
      ...['bed', 'tra', 'ssm', 'ses', 'ecr'].map((b, i) => ({ a: 'ec2', b, d: 'rl', fo: 121 + i * 88 - 345 })), { a: 'ev', b: 'ec2', d: 'lr', to: 121 + 5 * 88 - 345 }] }
}

function deployNorth() {
  const pod = (id, x, y, t, s, h = 58) => art(id, x, y, 176, h, t, s, undefined, 'pod')
  const groups = [cube('pc', 26, 100, 200, 236, 'device', 'Computer of a person'), cube('cf', 276, 100, 190, 74, 'AWS service', 'CloudFront + WAF', { icon: 'waf' }), cube('alb', 276, 262, 190, 74, 'AWS service', 'Load balancer', { icon: 'elb' }), cube('web', 276, 424, 190, 74, 'AWS service', 'S3: portal', { icon: 's3' }),
    { id: 'eks', k: 'eks', x: 520, y: 66, w: 560, h: 672, t: 'Amazon EKS' }, { id: 'za', k: 'zone', x: 536, y: 108, w: 258, h: 780, t: 'Zone a' }, { id: 'zb', k: 'zone', x: 810, y: 108, w: 258, h: 780, t: 'Zone b' },
    ...['a', 'b'].flatMap((z, i) => { const x = 552 + i * 274; return [cube(`p${z}`, x, 152, 212, 262, 'device', 'Platform'), cube(`e${z}`, x, 446, 212, 122, 'device', 'VS Code, 0 to many'), cube(`t${z}`, x, 600, 212, 122, 'device', i ? 'Long work, 0 to many' : 'Trainings, 0 to many')] }),
    cube('dba', 552, 780, 212, 84, 'AWS service', 'PostgreSQL', { icon: 'rds' }), cube('dbb', 826, 780, 212, 84, 'AWS service', 'Standby copy', { icon: 'rds' }),
    ...services(1130, 100, [['s3', 's3', 'S3: 4 buckets'], ['bed', 'bedrock', 'Bedrock'], ['tra', 'transcribe', 'Transcribe'], ['ssm', 'ssm', 'Parameter Store'], ['ses', 'ses', 'SES'], ['cc', 'codecommit', 'CodeCommit'], ['ecr', 'ecr', 'ECR']]), cube('spark', 1130, 716, 214, 62, 'AWS service', 'EMR Serverless', { icon: 'emr', st: 'later' })]
  const nodes = [art('browser', 40, 152, 170, 66, 'Browser', 'opens the portal'), art('vsc', 40, 240, 170, 78, 'VS Code', 'with the Nexus extension'),
    ...['a', 'b'].flatMap((z, i) => { const x = 570 + i * 274; return [pod(`api${z}`, x, 206, 'nexus-api', 'one in each zone'), pod(`air${z}`, x, 274, i ? 'nexus-mlflow' : 'nexus-airflow', ''), pod(`x${z}`, x, 342, i ? 'VS Code starter' : 'Airflow scheduler', '')] }),
    pod('eda', 570, 498, 'VS Code', 'one per person'), pod('edb', 844, 498, 'VS Code', 'one per person'), pod('tr', 570, 652, 'Training', 'no network'), pod('ov', 844, 652, 'Long pipeline', 'no network')]
  return { id: '09-deployment-north-star', title: 'Deployment of the North Star', notation: 'UML deployment diagram with AWS icons',
    claim: 'Two zones, a database with a standby copy, and groups of machines that go down to zero when nobody works.', w: 1370, h: 908, groups, nodes,
    edges: [{ a: 'pc', b: 'cf', d: 'rl', fo: -81, t: 'HTTPS' }, { a: 'cf', b: 'alb', d: 'bt', t: 'private' }, { a: 'cf', b: 'web', d: 'lr', p: [[276, 137], [252, 137], [252, 461], [276, 461]] },
      { a: 'alb', b: 'pa', d: 'rl', fo: -10, to: 6 }, { p: [[466, 312], [496, 312], [496, 507], [552, 507]] }, { a: 'dba', b: 'dbb', d: 'rl', t: 'copies' },
      ...['s3', 'bed', 'tra', 'ssm', 'ses', 'cc', 'ecr'].map((b, i) => ({ a: 'eks', b, d: 'rl', fo: 131 + i * 88 - 402 }))] }
}

function flow() {
  const nodes = []
  const edges = []
  const lane = (i) => 20 + i * 340
  const act = (id, c, y, t, s, place, h = 54) => nodes.push({ id, k: 'act', x: lane(c) + 24, y, w: 180, h, t, s, place })
  const dec = (id, c, y, t, h = 92) => nodes.push({ id, k: 'dec', x: lane(c) + 14, y, w: 200, h, t })
  const stop = (id, c, y, t) => nodes.push({ id, k: 'stop', x: lane(c) + 268, y, w: 22, h: 22, t, lw: 94 })
  const go = (...ids) => ids.slice(1).forEach((b, i) => edges.push({ a: ids[i], b, d: 'bt', t: nodes.find((n) => n.id === ids[i]).k === 'dec' ? '[yes]' : '', lx: nodes.find((n) => n.id === ids[i]).k === 'dec' ? nodes.find((n) => n.id === ids[i]).x + 122 : undefined }))
  const no = (a, b) => edges.push({ a, b, d: 'rl', t: '[no]' })
  nodes.push({ id: 'start', k: 'start', x: lane(0) + 104, y: 72, w: 20, h: 20 })
  act('up', 0, 112, 'Upload a file', 'Person')
  dec('d1', 0, 186, 'Does it open, and is it new?')
  stop('s1', 0, 221, 'The upload is refused')
  act('br', 0, 306, 'Keep the original', 'bronze', 's3')
  act('cl', 0, 384, 'Clean it', 'Airflow', 'server')
  dec('d2', 0, 458, 'Are there few bad rows?')
  stop('s2', 0, 493, 'Stops. The last good version stays')
  act('si', 0, 578, 'Keep the good rows', 'silver, ids as codes', 's3')
  act('jo', 0, 656, 'Join the tables', 'Airflow', 'server')
  dec('d3', 0, 730, 'No extra rows, nothing from the future?', 104)
  stop('s3', 0, 771, 'Stops')
  act('go', 0, 862, 'Table ready to use', 'gold', 's3')
  go('start', 'up', 'd1', 'br', 'cl', 'd2', 'si', 'jo', 'd3', 'go')

  dec('m1', 1, 100, 'Write code, or fill in a form?', 100)
  nodes.push({ id: 'form', k: 'act', x: lane(1) + 230, y: 236, w: 94, h: 58, t: 'Fill in the form', s: '' })
  act('wr', 1, 238, 'Write in VS Code', 'browser or computer')
  act('sa', 1, 330, 'Save the code', 'repository, CodeCommit', 'managed')
  act('tr', 1, 408, 'Try', 'closed container', 'eks')
  act('re', 1, 486, 'See the results', 'only validation records')
  dec('m2', 1, 566, 'Good enough?', 84)
  act('mv', 1, 690, 'Press Make a version', 'Person')
  edges.push({ a: 'm1', b: 'wr', d: 'bt', t: '[code]', lx: lane(1) + 140 }, { a: 'm1', b: 'form', d: 'rt', t: '[form]' }, { a: 'form', b: 'sa', d: 'br' })
  go('wr', 'sa', 'tr', 're', 'm2', 'mv')
  edges.push({ a: 'm2', b: 'wr', d: 'll', m: lane(1) + 8, t: '[no]', lx: lane(1) + 14, ly: 640 })

  act('ts', 2, 84, 'Build training set', 'Airflow', 'server')
  dec('v1', 2, 156, 'Outcomes complete, no customer twice?', 104)
  stop('x1', 2, 197, 'Stops')
  act('cc', 2, 286, 'Check the code', 'closed container', 'eks')
  dec('v2', 2, 358, 'Runs, no passwords, fixed libraries?', 104)
  stop('x2', 2, 399, 'Says the file, the reason and the fix')
  act('tn', 2, 488, 'Train', 'closed container', 'eks')
  act('sc', 2, 564, 'Score test records', 'outcomes stay hidden', 'eks', 62)
  act('ev', 2, 648, 'Measure the KPIs', 'Airflow and MLflow', 'server')
  dec('v3', 2, 722, 'Within the limits?', 84)
  stop('x3', 2, 753, 'No version is made')
  act('rg', 2, 842, 'Register the version', 'Nexus and MLflow', 'server')
  go('ts', 'v1', 'cc', 'v2', 'tn', 'sc', 'ev', 'v3', 'rg')

  dec('q1', 3, 84, 'Has a model file and an evaluation?', 104)
  stop('y1', 3, 125, 'Production is refused')
  dec('q2', 3, 230, 'Does another person approve it?', 104)
  stop('y2', 3, 271, 'Stays registered')
  act('pr', 3, 376, 'Production', 'Nexus decides the stage')
  act('ds', 3, 462, 'Score new data', 'on its schedule', 'eks')
  act('pd', 3, 548, 'Predictions', 'gold', 's3')
  act('oc', 3, 634, 'The outcomes arrive', 'an outcome file')
  act('pf', 3, 720, 'Compare them', 'performance, in gold', 's3')
  nodes.push({ id: 'end', k: 'end', x: lane(3) + 102, y: 812, w: 24, h: 24 })
  go('q1', 'q2', 'pr', 'ds', 'pd', 'oc', 'pf', 'end')
  for (const [a, b] of [['d1', 's1'], ['d2', 's2'], ['d3', 's3'], ['v1', 'x1'], ['v2', 'x2'], ['v3', 'x3'], ['q1', 'y1'], ['q2', 'y2']]) no(a, b)
  const over = (a, b, c) => { const s = nodes.find((n) => n.id === a); const e = nodes.find((n) => n.id === b); const x = lane(c) - 9; const cy = s.y + s.h / 2; edges.push({ p: [[s.x + s.w, cy], [x, cy], [x, 66], [e.x + e.w / 2, 66], [e.x + e.w / 2, e.y]] }) }
  over('go', 'm1', 1); over('mv', 'ts', 2); over('rg', 'q1', 3)
  return { id: '10-flow', title: 'From a file to a model in production', notation: 'UML activity diagram',
    claim: 'Every place where the process can stop, and why. The last good version always stays.', w: 1390, h: 944, nodes, edges,
    groups: ['1. Data', '2. Model', '3. Version', '4. Production'].map((t, i) => ({ id: `l${i}`, k: 'lane', odd: i % 2, x: lane(i) - 5, y: 20, w: 340, h: 908, t })) }
}

/** The same way as flow(), as a classic flowchart: ovals, rectangles, parallelograms, diamonds and cylinders. */
function flowchart() {
  const PITCH = 456
  const SIZE = { term: [130, 44], proc: [226, 58], io: [240, 58], disk: [226, 72], dec: [256, 116] }
  const nodes = []
  const edges = []
  const left = (c) => 16 + c * PITCH
  const middle = (c) => left(c) + 156
  const ask = { fill: '#eaf3fc', line: '#0972d3', size: 14 }
  const ends = []
  // Each step: [id, shape, title, who or where, and for a question, how it ends when the answer is no].
  const column = (c, steps) => {
    let y = 92
    steps.forEach(([id, k, t, s, no], i) => {
      const [w, h] = SIZE[k]
      nodes.push({ id, k, x: middle(c) - w / 2, y, w, h, t, s, ...(k === 'dec' ? ask : {}) })
      if (no) {
        nodes.push({ id: `${id}-no`, k: 'term', bad: 1, x: left(c) + 312, y: y + h / 2 - 32, w: 112, h: 64, t: no })
        edges.push({ a: id, b: `${id}-no`, d: 'rl', t: 'No' })
      }
      if (i) edges.push({ a: steps[i - 1][0], b: id, d: 'bt', ...(steps[i - 1][1] === 'dec' ? { t: steps[i - 1][5] ?? 'Yes', lx: middle(c) + 22, ly: y - 14 } : {}) })
      y += h + 36
    })
    ends.push(y)
  }
  column(0, [['start', 'term', 'Start'], ['up', 'io', 'Upload a file', 'Person'], ['d1', 'dec', 'Does it open, and is it new?', '', 'End: the file is refused'],
    ['br', 'disk', 'Keep the original', 'bronze'], ['cl', 'proc', 'Clean it', 'Airflow'], ['d2', 'dec', 'Are there few bad rows?', '', 'End: the last good data stays'],
    ['si', 'disk', 'Keep the good rows', 'silver, ids as codes'], ['jo', 'proc', 'Join the tables', 'Airflow'], ['d3', 'dec', 'No extra rows, nothing from the future?', '', 'End: no table is made'], ['go', 'disk', 'Table ready to use', 'gold']])
  column(1, [['m1', 'dec', 'Write code, or fill in a form?', '', '', 'Code'], ['wr', 'proc', 'Write in VS Code', 'browser or computer'], ['sa', 'disk', 'Save the code', 'repository, CodeCommit'],
    ['tr', 'proc', 'Try it', 'closed container'], ['re', 'io', 'See the results', 'only validation records'], ['m2', 'dec', 'Good enough?'], ['mv', 'io', 'Press Make a version', 'Person']])
  column(2, [['ts', 'proc', 'Build the training set', 'Airflow'], ['v1', 'dec', 'Outcomes complete, no customer twice?', '', 'End: no version is made'], ['cc', 'proc', 'Check the code', 'closed container'],
    ['v2', 'dec', 'Runs, no passwords, fixed libraries?', '', 'End: says the file and the fix'], ['tn', 'proc', 'Train', 'closed container'], ['sc', 'proc', 'Score the test records', 'outcomes stay hidden'],
    ['ev', 'proc', 'Measure the KPIs', 'Airflow and MLflow'], ['v3', 'dec', 'Within the limits?', '', 'End: no version is made'], ['rg', 'disk', 'Register the version', 'Nexus and MLflow']])
  column(3, [['q1', 'dec', 'Has a model file and an evaluation?', '', 'End: production is refused'], ['q2', 'dec', 'Does another person approve it?', '', 'End: it stays registered'], ['pr', 'proc', 'Move to production', 'Nexus decides the stage'],
    ['ds', 'proc', 'Score new data', 'on its schedule'], ['pd', 'disk', 'Keep the predictions', 'gold'], ['oc', 'io', 'The outcomes arrive', 'an outcome file'], ['pf', 'proc', 'Compare them', 'performance, in gold'], ['end', 'term', 'End']])

  const at = (id) => nodes.find((n) => n.id === id)
  const [ask1, write, ask2] = ['m1', 'wr', 'm2'].map(at)
  nodes.push({ id: 'form', k: 'proc', x: left(1) + 312, y: write.y, w: 112, h: 58, t: 'Fill in the form' })
  edges.push({ a: 'm1', b: 'form', d: 'rt', t: 'Form', lx: left(1) + 326, ly: ask1.y + ask1.h / 2 - 8 }, { a: 'form', b: 'sa', d: 'br' })
  edges.push({ a: 'm2', b: 'm1', d: 'll', m: left(1) + 10, t: 'No', lx: left(1) + 24, ly: ask2.y + ask2.h / 2 + 20 })
  // From the bottom of one column to the top of the next, through the white space between them.
  for (const [a, b, c] of [['go', 'm1', 1], ['mv', 'ts', 2], ['rg', 'q1', 3]]) {
    const [s, e] = [at(a), at(b)]
    const x = left(c) - 12
    const y = s.y + s.h / 2
    edges.push({ p: [[s.x + s.w - (s.k === 'io' ? 10 : 0), y], [x, y], [x, 68], [middle(c), 68], [middle(c), e.y]] })
  }
  const h = Math.max(...ends) - 36 + 22 - 20
  const y = h + 40
  const key = [['term', 'Start or end', 74, 30], ['proc', 'A step', 74, 34], ['io', 'What goes in or comes out', 84, 34], ['dec', 'A question', 84, 42], ['disk', 'Data that is kept', 74, 40], ['term', 'The process stops here', 74, 30, 1]]
  key.forEach(([k, t, w, high, bad], i) => {
    const x = 26 + i * 300
    nodes.push({ id: `key${i}`, k, bad, x, y: y + 21 - high / 2, w, h: high, t: '', ...(k === 'dec' ? ask : {}) }, { id: `word${i}`, k: 'label', x: x + w + 12, y: y + 11, w: 200, h: 20, t, size: 14 })
  })
  return { id: '14-flowchart', title: 'Flowchart: from a file to a model in production', notation: 'Classic flowchart',
    claim: 'Each step, each question with its yes and no, and each place where the process stops.', w: left(4) - 8, h: y + 58, nodes, edges,
    groups: ['1. Data', '2. Model', '3. Version', '4. Production'].map((t, i) => ({ id: `l${i}`, k: 'area', fill: '#fafbfc', x: left(i), y: 20, w: PITCH - 24, h, t })) }
}

const makeVersion = () => sequence({ id: '11-sequence', title: 'What happens when someone presses Make a version', notation: 'UML sequence diagram',
  claim: 'Airflow gives the orders, but the code of a person only runs in closed containers, and only Nexus registers the version.', left: 96, top: 24, gap: 186,
  parts: [{ id: 'p', t: 'Person', s: 'in the portal' }, { id: 'n', t: 'Nexus API' }, { id: 'a', t: 'Airflow' }, { id: 'k', t: 'Closed container', s: 'k3s, later EKS' }, { id: 's', t: 'Amazon S3' }, { id: 'm', t: 'MLflow' }],
  messages: [{ a: 'p', b: 'n', t: 'Make a version' }, { a: 'n', b: 'n', t: 'May this person do it?' }, { a: 'n', b: 'a', t: 'start Train' }, { a: 'n', b: 'p', t: 'It has started', back: 1 },
    { a: 'a', b: 's', t: 'read the exact version of the data' }, { a: 'a', b: 's', t: 'write the training set' }, { a: 'a', b: 'k', t: 'check the code' }, { a: 'k', b: 'a', t: 'result', back: 1 },
    { frame: 'alt', t: '[the code does not pass]' }, { a: 'a', b: 'n', t: 'file, reason and fix' }, { a: 'n', b: 'p', t: 'It stopped, and how to fix it', back: 1 }, { other: '[the code passes]' },
    { a: 'a', b: 'k', t: 'train, without the test records' }, { a: 'k', b: 'a', t: 'model', back: 1 }, { a: 'a', b: 'k', t: 'score the test records' }, { a: 'k', b: 'a', t: 'predictions', back: 1 }, { a: 'a', b: 'a', t: 'KPIs, and are they within the limits?' },
    { a: 'a', b: 'm', t: 'data, commit, libraries, KPIs and model' }, { a: 'm', b: 's', t: 'keep the model file' }, { a: 'a', b: 's', t: 'result, with its manifest' }, { a: 'a', b: 'n', t: 'finished' }, { a: 'n', b: 'n', t: 'register the version' }, { a: 'n', b: 'p', t: 'Version 4 is ready to approve', back: 1 }, { close: 1 }] })

function data() {
  const s3 = (id, x, t, s) => ({ id, k: 'aws', icon: 's3', x, y: 300, w: 60, h: 60, t, s, lw: 190 })
  const box = (id, x, y, w, h, t, s, place) => ({ id, k: 'box', x, y, w, h, t, s, place })
  const nodes = [{ id: 'people', k: 'aws', icon: 'users', x: 24, y: 304, w: 52, h: 52, t: 'A file', s: 'CSV or Parquet' },
    s3('bronze', 170, 'Bronze', 'as it arrived\nraw/<project>/<table>/version=v0003'), s3('silver', 460, 'Silver', 'clean, ids as codes\n<project>/<table>/version=v0003'), s3('gold', 750, 'Gold', 'ready to use\n<project>/<table>/version=v0002'), s3('ml', 1040, 'ml', 'not medallion\ntraining-sets, code, runs, mlflow'),
    box('clean', 262, 92, 166, 84, 'Clean', 'types, duplicates, ranges', 'server'), box('join', 552, 92, 166, 84, 'Build a table', 'no extra rows, nothing from the future', 'server'), box('set', 842, 92, 166, 84, 'Training set', 'no customer in two parts', 'server'), box('train', 1132, 92, 166, 84, 'Train', 'in a closed container', 'eks'),
    box('quar', 262, 456, 166, 74, 'Quarantine', 'bad rows, with the reason', 'stop'), box('score', 697, 456, 166, 74, 'Score, and compare', 'predictions and performance', 'eks'), box('mlflow', 1132, 448, 166, 90, 'MLflow', 'path, version, fingerprint, commit. Never records of customers', 'managed'),
    { id: 'n', k: 'label', x: 24, y: 580, w: 1270, h: 40, t: 'Every version folder has a _manifest.json, written last: who, when, how many rows, and every version it came from. Without it, the version does not exist.', size: 14 }]
  return { id: '12-data', title: 'The data: bronze, silver, gold and ml', notation: 'AWS icons', claim: 'Airflow moves the data from left to right, and MLflow records which exact version each model used.', w: 1330, h: 636, nodes,
    groups: [{ id: 'air', k: 'soft', x: 242, y: 54, w: 1072, h: 146, t: 'Airflow runs these pipelines' }],
    edges: [{ a: 'people', b: 'bronze', d: 'rl' }, { a: 'bronze', b: 'clean', d: 'tl' }, { a: 'clean', b: 'silver', d: 'rt', to: -10 }, { a: 'silver', b: 'join', d: 'tl', fo: 14 }, { a: 'join', b: 'gold', d: 'rt', to: -10 }, { a: 'gold', b: 'set', d: 'tl', fo: 14 }, { a: 'set', b: 'ml', d: 'rt', to: -10 }, { a: 'ml', b: 'train', d: 'tl', fo: 14 },
      { a: 'clean', b: 'quar', d: 'bt', t: 'bad rows', ly: 420 }, { a: 'gold', b: 'score', d: 'bt', t: 'reads, and writes back' }, { a: 'train', b: 'mlflow', d: 'bt', t: 'records' }, { a: 'mlflow', b: 'ml', d: 'lb', t: 'model files', lx: 1094, ly: 512 }] }
}

function way() {
  const X = 190
  const W = 190
  const cols = ['Today', 'First server', 'Long trainings', 'EKS rehearsal', 'Platform moves', 'North Star']
  const rows = [
    ['Entrance', [[1, 'This computer', 'computer'], [3, 'CloudFront, only our addresses', 'managed'], [1, '+ load balancer', 'managed'], [1, '+ firewall', 'managed']]],
    ['Nexus, MLflow, Airflow', [[1, 'Docker Compose', 'computer'], [3, 'The same Docker Compose, on one server', 'server'], [1, 'EKS', 'eks'], [1, 'EKS, two zones', 'eks']]],
    ['Database', [[1, 'Container', 'computer'], [4, 'PostgreSQL managed by AWS. It does not move again.', 'managed'], [1, 'with a standby copy', 'managed']]],
    ['Trainings', [[2, 'Runner: one at a time', 'computer'], [2, 'k3s, and a machine for the long ones', 'server'], [1, 'Groups of machines', 'eks'], [1, 'Groups, 0 to many', 'eks']]],
    ['VS Code', [[1, 'In the browser', 'computer'], [1, 'Simple editor', 'server'], [2, 'On the computer of each person', 'computer'], [2, 'There, or in the browser', 'eks']]],
    ['Files', [[1, 'Folder /data', 'computer'], [1, 'Disk of the server', 'server'], [4, 'Four S3 buckets: bronze, silver, gold and ml', 's3']]],
    ['Data allowed', [[5, 'Only invented data', ''], [1, 'Real, after compliance', 'stop']]],
    ['Cost, 10 people', [[1, '$0 of servers', ''], [1, `$${dollars('server')} a month`, ''], [1, `$${dollars('long')} a month`, ''], [1, '+ $2.42, once', ''], [1, `$${dollars('platform')} a month`, ''], [1, `$${dollars('north')} a month`, '']]]]
  const nodes = cols.map((t, i) => ({ id: `h${i}`, k: 'label', x: X + i * W + 8, y: 24, w: 180, h: 20, t, bold: 1, size: 16 }))
  rows.forEach(([t, cells], r) => {
    const y = 66 + r * 68
    nodes.push({ id: `r${r}`, k: 'label', x: 16, y: y + 18, w: 165, h: 40, t, bold: 1, size: 14 })
    let c = 0
    cells.forEach(([n, s, place], i) => { if (s) nodes.push({ id: `c${r}-${i}`, k: 'box', x: X + c * W + 4, y, w: n * W - 8, h: 54, t: s, s: '', place, light: 1, size: 14 }); c += n })
  })
  return { id: '13-way-to-north-star', title: 'The way from today to the North Star', notation: 'Stages by parts', claim: 'What is built for one stage is kept in the next. Each stage moves one thing, and can be undone. All the prices are calculated in the same way.', w: 1344, h: 626, nodes, edges: [],
    groups: cols.map((_, i) => ({ id: `g${i}`, k: 'lane', odd: i % 2, x: X + i * W, y: 12, w: W, h: 602, t: '' })) }
}

export const UML = [flowchart(), components(), deployServer(), deployNorth(), flow(), makeVersion(), data(), way()]
