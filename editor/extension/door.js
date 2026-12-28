// The program beside VS Code, which reaches Nexus (editor/nexus_editor/door.py).
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const PLACE = path.join(os.homedir(), '.nexus', 'door.json');

/** Asks the door. An answer that is not a success is an error with words for the person. */
function ask(method, where, about) {
  const { port, password } = JSON.parse(fs.readFileSync(PLACE, 'utf8'));
  const isGet = method === 'GET';
  const address = isGet ? `${where}?${new URLSearchParams(about)}` : where;
  const headers = { 'X-Nexus-Door': password, 'Content-Type': 'application/json' };
  return new Promise((resolve, reject) => {
    const asked = http.request(
      { host: '127.0.0.1', port, method, path: address, headers, timeout: 60_000 },
      (answer) => {
        const parts = [];
        answer.on('data', (part) => parts.push(part));
        answer.on('end', () => {
          let said = {};
          try {
            said = JSON.parse(Buffer.concat(parts).toString('utf8'));
          } catch {
            // An answer that is not understood is a problem all the same.
          }
          if (answer.statusCode === 200) resolve(said);
          else reject(new Error(said.message ?? 'Something went wrong.'));
        });
        answer.on('error', reject);
      }
    );
    asked.on('timeout', () => asked.destroy(new Error('Nexus takes too long to answer.')));
    asked.on('error', reject);
    asked.end(isGet ? undefined : JSON.stringify(about));
  });
}

module.exports = { ask };
