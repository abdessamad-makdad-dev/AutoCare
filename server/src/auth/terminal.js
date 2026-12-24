import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

export function interactiveTerminal() {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (hidden) callback();
      else process.stdout.write(chunk, callback);
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const abort = new AbortController();
  terminal.on('SIGINT', () => abort.abort());
  terminal.on('close', () => abort.abort());
  const ask = (label) => terminal.question(label, { signal: abort.signal });
  return {
    ask,
    async askPassword(label) {
      process.stdout.write(label);
      hidden = true;
      try {
        return await ask('');
      } finally {
        hidden = false;
        process.stdout.write('\n');
      }
    },
    close: () => terminal.close(),
  };
}
