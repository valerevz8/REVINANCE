// npm test: builds the test copy of the app, then runs every tests/**/*.test.mjs in its own process
// (each file gets a clean fake browser and database). Exits with code 1 if any check fails, so CI blocks the deploy.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, TZ: 'Asia/Jakarta' }; // the app's dates are Jakarta dates; CI machines run in UTC

const b = spawnSync(process.execPath, [join(root, 'tests', 'build.mjs')], { stdio: 'inherit', env });
if (b.status !== 0) process.exit(1);

const only = process.argv[2]; // optional filter, e.g. `npm test -- statement`
const files = ['unit', 'integration'].flatMap((d) => readdirSync(join(root, 'tests', d)).filter((f) => f.endsWith('.test.mjs')).map((f) => join(root, 'tests', d, f)))
  .filter((f) => !only || f.includes(only));

let pass = 0, fail = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [join(root, 'tests', 'support', 'harness.mjs'), f], { encoding: 'utf8', env, timeout: 180000 });
  const text = (r.stdout || '') + (r.stderr || '');
  const m = /pass (\d+) fail (\d+)\s*$/.exec(text.trim());
  const p = m ? Number(m[1]) : 0, fl = m ? Number(m[2]) : 1;
  pass += p; fail += fl;
  console.log(`${fl ? 'FAIL' : ' ok '}  ${relative(root, f)}  (${p} passed${fl ? `, ${fl} failed` : ''})`);
  if (fl || !m) console.log(text.trim().split('\n').map((l) => '      ' + l).join('\n'));
}
console.log(`\n${pass} passed, ${fail} failed, ${files.length} files`);
process.exit(fail || files.length === 0 ? 1 : 0);
