// The gate for every slice. Independent checks run together; the browser run needs the build first.
import { spawn } from 'node:child_process';

const run = (name, command) =>
  new Promise((resolve) => {
    const child = spawn(command, { shell: true });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      console.log(`${code ? 'FAIL' : 'pass'}  ${name}`);
      if (code || name === 'browser') console.log(output);
      resolve(code === 0);
    });
  });

const browser = async () =>
  (await run('build', 'npm run -s build -- --mode test')) && (await run('browser', 'npm run -s inspect'));
const results = await Promise.all([run('types', 'npm run -s typecheck'), run('unit tests', 'npm test'), browser()]);
process.exit(results.every(Boolean) ? 0 : 1);
