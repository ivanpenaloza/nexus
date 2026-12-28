// What each stage costs a month, always calculated in the same way: on from Monday to Friday, 8:00
// to 18:00, in us-west-2, on demand, with the tests, the assistant and tax. The page and
// infrastructure.md take their numbers from here; build.mjs fails if they say something else.
// `node docs/architecture/source/costs.mjs` writes every line.
import { fileURLToPath } from 'node:url'

export const HOURS = 236 // 217 worked, and the minutes to start, to stop and to update
export const TAX = 0.16
const MONTH = 730
// Public prices of AWS in USD, read on 28 December 2026.
const P = {
  r6aLarge: 0.1134, trainingMachine: 0.05796, rdsMicro: 0.016, rdsSmall: 0.032, rdsDisk: 0.115,
  disk: 0.08, address: 0.005, cluster: 0.1, balancer: 0.0225, firewall: 6.6, cloudfrontPro: 15,
}
const TESTS = 2.8
const ASSISTANT = 21.84 // 10 questions in each working day, for everybody together, at 10 cents
const TRAINING_HOURS = { 10: 76, 50: 380 } // paid hours of the machines that only train
const FILES = { 10: 3.03 + 3.9, 50: 14.15 + 19.5 } // S3, and S3 seen as a folder: 100 and 500 GB
const LOGS = { 10: 3.66, 50: 6.84 }
const KEY = { 10: 1.1, 50: 1.2 }

/** Every line of a stage, before tax, for 10 or 50 people. */
export function lines(stage, people) {
  const many = people === 50
  const eks = stage === 'platform' || stage === 'north'
  const zones = stage === 'north' ? 2 : 1
  const first = stage === 'server'
  const database = (many ? P.rdsSmall : P.rdsMicro) * HOURS + 20 * P.rdsDisk
  const all = [
    ['Machines of Nexus', P.r6aLarge * HOURS * zones],
    ['Database looked after by AWS', database * zones],
    ['Disks and their copies', first ? 5 : eks ? 1.3 * zones : many ? 5.05 : 3.45],
    ['Public addresses', eks ? P.address * HOURS * zones : first ? P.address * HOURS : P.address * MONTH],
    ['Images, alarms, mail', 0.8],
  ]
  if (!first) all.push(['Files in S3', FILES[people]], ['Logs, key and domain', LOGS[people] + KEY[people] + 1.33 - 0.2])
  if (stage === 'long') all.push(['Machines only for trainings', many ? TRAINING_HOURS[50] * P.trainingMachine + 7.68 : 1.28])
  if (eks) all.push(['Machines only for trainings', TRAINING_HOURS[people] * P.trainingMachine],
    ['The cluster, also at night', P.cluster * MONTH], ['Load balancer, also at night', P.balancer * MONTH + 1.16])
  if (stage === 'north' && !many) all.push(['Firewall', P.firewall])
  if (many && !first) all.push(['CloudFront, with its firewall', P.cloudfrontPro])
  all.push(['Tests of each change', TESTS], ['Assistant, 10 questions a day for everybody', ASSISTANT])
  return all
}

export const total = (stage, people) => lines(stage, people).reduce((sum, [, v]) => sum + v, 0) * (1 + TAX)
/** What one more hour costs, with tax: of the server and its database, and of the machine of the long trainings. */
export const HOUR = {
  server: (P.r6aLarge + P.rdsMicro + P.address) * (1 + TAX),
  long: (P.trainingMachine + P.address) * (1 + TAX),
}
/** As people read it: 92 */
export const dollars = (stage, people = 10) => Math.round(total(stage, people))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const stage of ['server', 'long', 'platform', 'north'])
    for (const people of stage === 'server' ? [10] : [10, 50]) {
      console.log(`\n${stage}, ${people} people`)
      for (const [t, v] of lines(stage, people)) console.log(`  ${t.padEnd(46)}${v.toFixed(2).padStart(8)}`)
      console.log(`  ${'With tax'.padEnd(46)}${total(stage, people).toFixed(2).padStart(8)}`)
    }
}
