const assert = require('node:assert/strict');
const { test } = require('node:test');

const { listen } = require('../extension/listen');

const calm = { problem: null, waiting: [], refused: {}, conflicts: {} };
const never = () => new Promise(() => undefined);
const atOnce = async () => undefined;

/** The door gives these answers, a number being the save that it asks for. Then it all stops. */
async function follow({ answers, save = async () => '', wait }) {
  const heard = [];
  const shown = [];
  const look = async (about) => {
    await null;
    heard.push([about.saved, about.unsaved]);
    const next = answers.shift();
    if (answers.length === 0) listening.stop();
    if (next instanceof Error) throw next;
    return { ...calm, save: next };
  };
  const listening = listen({ look, show: (state) => shown.push(state.problem), save, wait });
  await listening.ended;
  return { heard, shown };
}

test('it saves when it is told, and says it in the next question', async () => {
  let saves = 0;
  const save = async () => ((saves += 1), 'a.py');
  const { heard } = await follow({ answers: [0, 1, 1, 1], save, wait: never });
  assert.deepEqual(heard, [[0, ''], [0, ''], [1, 'a.py'], [1, 'a.py']]);
  assert.equal(saves, 1);
});

test('a save that never ends does not stop the state, nor the next save', async () => {
  let saves = 0;
  const save = () => ((saves += 1), saves === 1 ? never() : Promise.resolve(''));
  const { heard, shown } = await follow({ answers: [1, 1, 1, 2, 2, 2], save, wait: atOnce });
  assert.equal(shown.length, 5);
  assert.deepEqual([saves, heard[2][0], heard.at(-1)[0]], [2, 0, 2]);
});

test('a save that fails is not said as done', async () => {
  const save = async () => {
    throw new Error('The window was closed.');
  };
  const { heard } = await follow({ answers: [1, 1, 1], save, wait: never });
  assert.deepEqual(heard, [[0, ''], [0, ''], [0, '']]);
});

test('when the door fails it says so, waits, and asks again', async () => {
  const waited = [];
  const wait = async (ms) => void waited.push(ms);
  const { shown } = await follow({ answers: [0, new Error('No answer.'), 0, 0], wait });
  assert.deepEqual(shown, [null, 'No answer.', null]);
  assert.equal(waited.length, 1);
  assert.ok(waited[0] >= 1000);
});
