// What each stage costs a month, always calculated in the same way: 10 people, on from Monday to
// Friday, 8:00 to 18:00, in us-west-2, on demand, with the tests, the assistant and tax. This is the
// only source: build.mjs makes docs/costs.md and the page from here, and fails if infrastructure.md
// or a README says something else. `node docs/architecture/source/costs.mjs` writes every line.
//
// The lines of "server" follow infra/terraform/stacks/server: what is not there is not counted.
import { fileURLToPath } from 'node:url'

export const TAX = 0.16
const MONTH = 730
const DAYS = (365 * 5) / 7 / 12 // from Monday to Friday, in a month. Holidays are not taken off
// Each day from 7:30, when AWS turns the server on, to 18:15, when it is off. And 2 hours to update.
export const HOURS = Math.round(DAYS * 10.75 + 2)

// Public prices of AWS in USD, before tax, read on 28 December 2026 in
// https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/us-west-2/index.csv
export const P = {
  // AmazonEC2: an hour of each machine, and a month of each GB
  large: 0.1134, medium: 0.05796, disk: 0.08, copy: 0.05,
  // AmazonRDS: db.t4g.micro and its disk, in one zone and in two
  database: [0.016, 0.032], databaseDisk: [0.115, 0.23],
  // AmazonVPC: a public address, only while its machine is on
  address: 0.005,
  // AmazonS3: a GB kept; 1,000 writes; S3 Files, a GB kept ready, written and read
  s3: 0.023, s3Writes: 0.005, ready: 0.3, write: 0.06, read: 0.03,
  // AmazonECR a GB; AmazonCloudWatch an alarm, and a GB of logs with its month; AmazonSES 1,000 mails
  image: 0.1, alarm: 0.1, log: 0.53, mails: 0.1,
  // AmazonCloudFront: a GB that people upload. The rest is under its free amount of each month
  upload: 0.02,
  // CodeBuild: a minute of build.general1.medium
  build: 0.01,
  // AmazonEKS and AWSELB: an hour, also at night. awswaf: the list, a rule, a million requests
  cluster: 0.1, balancer: 0.0225, balancerUse: 0.008, firewall: 5 + 1 + 0.6,
  // AmazonRoute53 a zone; awskms a key; a .com name costs 16 a year
  zone: 0.5, key: 1, name: 16 / 12,
}

// What 10 people use. These are guesses until there is a month of real use.
const USE = {
  files: 100, // GB in S3, all the buckets together
  old: 10, // GB of old copies, which stay for 7 days
  writes: 100, // thousands of files written in S3
  ready: 10, // GB that S3 Files keeps ready, because somebody used them in the last 7 days
  arrives: 10, // GB of new files
  images: 5, // GB: three versions of Nexus. They share most of what they have
  tests: 40, // times that all the tests run, of 7 paid minutes
  questions: 10, // to the assistant in each working day, everybody together, at 10 cents
  training: (200 * 23) / 60, // hours of 200 trainings of 10 minutes, with the machine starting and ending
  logs: 2, // GB
}

/** GB of each disk. In EKS a disk exists only while its machine does. */
const DISKS = { system: 30, data: 20, long: 16 }

/** In infra/terraform/stacks/server: the server or the long machine hangs, the database is nearly full. */
const ALARMS = 3
/** Machines with VS Code in the browser, in EKS: 8 people in each, so 10 people need two. */
export const EDITOR_MACHINES = 2

/** One hour of a machine with its address, before tax. */
const hour = (size) => P[size] + P.address

/** One of the machines for code, on in all the working hours, before tax. */
const editors = () => (hour('large') + (DISKS.system * P.disk) / MONTH) * HOURS

export const CODE = 'Machines for code: VS Code in the browser'
/** Every line of a stage, before tax. */
export function lines(stage) {
  const north = stage === 'north'
  const eks = stage !== 'server'
  const zones = north ? 2 : 1
  const at = zones - 1
  const all = [
    ['Machines of Nexus', P.large * HOURS * zones],
    ['Database looked after by AWS', P.database[at] * HOURS + 20 * P.databaseDisk[at]],
    ['Public addresses', P.address * HOURS * zones],
    ['Files in S3', (USE.files + USE.old) * P.s3 + USE.writes * P.s3Writes],
    ['S3 seen as folders (S3 Files)', USE.ready * P.ready + USE.arrives * (P.write + P.read)],
    ['Images, alarms, mail, uploads', USE.images * P.image + ALARMS * P.alarm + P.mails + USE.arrives * P.upload],
  ]
  if (eks) {
    all.push(['Disks, only while machines are on', (DISKS.system * HOURS * zones + DISKS.long * USE.training) * P.disk / MONTH],
      ['Machines of the trainings', hour('medium') * USE.training],
      ['The cluster, also at night', P.cluster * MONTH],
      ['Load balancer, also at night', P.balancer * MONTH + P.balancerUse * MONTH * 0.2],
      ['Logs, and images made by AWS', USE.logs * P.log + 80 * P.build])
  } else {
    all.push(['Disks: server, data, long trainings', (DISKS.system + DISKS.data + DISKS.long) * P.disk],
      ['A copy of the data disk each day', DISKS.data * P.copy])
  }
  if (north) all.push(['Firewall', P.firewall], ['Domain and own key', P.name + P.zone + P.key])
  if (eks) all.push([CODE, editors() * EDITOR_MACHINES])
  all.push(['Tests of each change', USE.tests * 7 * P.build], ['Assistant, 10 questions a day in all', DAYS * USE.questions * 0.1])
  return all
}

export const total = (stage) => lines(stage).reduce((sum, [, v]) => sum + v, 0) * (1 + TAX)
/** As people read it: 85 */
export const dollars = (stage) => Math.round(total(stage))
/** The same, without the machines for code. */
export const withoutCode = (stage) => Math.round(total(stage) - EDITOR_MACHINES * editors() * (1 + TAX))

/** What one more hour costs, with tax: of the server and its database, and of each kind of machine. */
export const HOUR = {
  server: (hour('large') + P.database[0]) * (1 + TAX),
  long: hour('medium') * (1 + TAX),
  large: hour('large') * (1 + TAX),
}
/** One of those machines, as people read it. With tax. */
export const EDITORS = Math.round(editors() * (1 + TAX))
/** A cluster of EKS for 8 hours, with one machine of each size. With tax, and once. */
export const REHEARSAL = (P.cluster + hour('large') + hour('medium') + ((DISKS.system + DISKS.long) * P.disk) / MONTH) * 8 * (1 + TAX)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const row = (t, v) => console.log(`  ${t.padEnd(46)}${v.toFixed(2).padStart(8)}`)
  for (const stage of ['server', 'eks', 'north']) {
    console.log(`\n${stage}, 10 people, ${HOURS} hours a month`)
    for (const [t, v] of lines(stage)) row(t, v)
    row('Tax, 16%', total(stage) - total(stage) / (1 + TAX))
    row('Total', total(stage))
    if (stage !== 'server') row('Total without the machines for code', withoutCode(stage))
  }
  console.log('\nApart, with tax')
  row('One hour more of the server', HOUR.server)
  row('One hour of the machine of the long trainings', HOUR.long)
  row('One hour of a machine of 16 GB in EKS', HOUR.large)
  row('VS Code in EKS, a month, for each 8 people', EDITORS)
  row('Rehearsal of EKS, 8 hours, once', REHEARSAL)
}
