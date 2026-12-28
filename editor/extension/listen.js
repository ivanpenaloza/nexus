// Always asking the door how the files are, and saving when it says so (editor/nexus_editor/door.py).
// Without VS Code, so it is tested alone (editor/tests/listen.test.js).

const ANSWER = 1.5; // seconds that the door can keep an answer, when nothing has to be saved
const PAUSE_MS = 1500; // after a failure
const SAVE_MS = 1500; // a save that takes longer goes on alone, and is said when it ends

const time = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * `look` asks the door, `show` draws what it says, and `save` saves everything of this window and
 * says the file that it could not.
 */
function listen({ look, show, save, wait = time }) {
  let isOver = false;
  let isFirst = true;
  let asked = 0;
  let done = { saved: 0, unsaved: '' };

  async function saveNow(number) {
    try {
      const unsaved = await save();
      // An older one that ends late says nothing new.
      if (number > done.saved) done = { saved: number, unsaved };
    } catch {
      // Without an answer, the door goes on with the files as they are in the folder.
    }
  }

  const ended = (async () => {
    while (!isOver) {
      try {
        const state = await look({ ...done, wait: isFirst ? 0 : ANSWER });
        if (isOver) return;
        isFirst = false;
        show(state);
        if (state.save > asked) {
          asked = state.save;
          await Promise.race([saveNow(asked), wait(SAVE_MS)]);
        }
      } catch (problem) {
        if (isOver) return;
        isFirst = true;
        show({ problem: problem.message, waiting: [], refused: {}, conflicts: {}, files: 0 });
        await wait(PAUSE_MS);
      }
    }
  })();
  return { ended, stop: () => (isOver = true) };
}

module.exports = { listen };
