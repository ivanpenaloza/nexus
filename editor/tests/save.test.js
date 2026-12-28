const assert = require('node:assert/strict');
const { test } = require('node:test');

const { save } = require('../extension/save.js');

/** VS Code, with the files that are not saved and what happens in each `saveAll`. */
function program(unsaved, onSave) {
  const listeners = new Set();
  const one = {
    times: 0,
    unsaved: () => [...unsaved],
    saveAll: async () => {
      one.times += 1;
      onSave(one.times, (file) => listeners.forEach((tell) => tell(file)));
    },
    onSaved: (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    pause: async () => undefined,
    listeners,
  };
  return one;
}

test('everything is saved the first time', async () => {
  const files = new Set(['a.py', 'b.py']);
  const code = program(files, () => files.clear());
  assert.equal(await save(code), '');
  assert.equal(code.times, 1);
  assert.equal(code.listeners.size, 0);
});

test('a file that the person goes on writing was saved as it was', async () => {
  const code = program(new Set(['a.py']), (_, tell) => tell('a.py')); // and dirty again
  assert.equal(await save(code), '');
});

test('a file that begins to change later is not waited for', async () => {
  const files = new Set(['a.py']);
  const code = program(files, () => {
    files.clear();
    files.add('later.py');
  });
  assert.equal(await save(code), '');
});

test('it tries again when another save was going on', async () => {
  const files = new Set(['a.py']);
  const code = program(files, (time) => time === 3 && files.clear());
  assert.equal(await save(code), '');
  assert.equal(code.times, 3);
});

test('it says the file that cannot be saved', async () => {
  const code = program(new Set(['a.py', 'locked.py']), (_, tell) => tell('a.py'));
  assert.equal(await save(code), 'locked.py');
});
