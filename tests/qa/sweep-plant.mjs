// sweep-plant.mjs - proves the publication sweep can fail. It copies the repo's files to a scratch folder under the
// system temp folder (never touching the repo), runs the strict sweep on the clean copy (must exit 0), then plants one
// kind of leak at a time, runs the sweep (must exit 1 and name the right rule) and removes the leak again.
//
//   node tests/qa/sweep-plant.mjs            prints a table; exit 1 if any plant is missed or the clean copy fails
//
// The planted text is written in pieces, so this file does not contain a leak itself and passes its own sweep.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRATCH = path.join(os.tmpdir(), `pandas-parlour-sweep-plant-${process.pid}`);
const j = (...p) => p.join('');
fs.rmSync(SCRATCH, { recursive: true, force: true });

// copy what would be published (tracked plus untracked and not ignored)
const list = [...new Set([
  ...execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'),
  ...execFileSync('git', ['ls-files', '-o', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n'),
].filter(Boolean))];
for (const f of list) {
  if (!fs.existsSync(path.join(ROOT, f))) continue;
  fs.mkdirSync(path.dirname(path.join(SCRATCH, f)), { recursive: true });
  fs.copyFileSync(path.join(ROOT, f), path.join(SCRATCH, f));
}
// the scratch copy is its own checkout, as the repo will be: the planted files are untracked there, as new files would be
execFileSync('git', ['init', '-q'], { cwd: SCRATCH });
fs.writeFileSync(path.join(SCRATCH, '.gitignore'), fs.readFileSync(path.join(ROOT, '.gitignore')));
fs.writeFileSync(path.join(SCRATCH, '.gitattributes'), fs.readFileSync(path.join(ROOT, '.gitattributes')));

const sweep = () => {
  const r = spawnSync(process.execPath, [path.join(SCRATCH, 'tests', 'qa', 'sweep.mjs'), '--strict', `--root=${SCRATCH}`], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout };
};

/** A plant: { name, rule (the sweep rule that must fire), file, apply(text) -> text } or { name, rule, make() } for a new file. */
const append = (file, text) => ({ file, apply: (t) => `${t}\n${text}\n` });
const PLANTS = [
  { name: 'Windows path (C: backslashes)', rule: 'local-path', ...append('src/ui/text.js', j('// see C:', '\\Users\\someone\\notes.txt')) },
  { name: 'drive path with forward slashes (D:)', rule: 'local-path', ...append('src/ui/text.js', j('// see D:', '/data/scripts/run.txt')) },
  { name: j('Drop', 'box path'), rule: 'sync-folder', ...append('README.md', j('Files are in the Drop', 'box folder.')) },
  { name: 'user-profile path', rule: 'local-path', ...append('src/ui/text.js', j('// ', '/Users', '/someone/x')) },
  { name: 'another email address', rule: 'email', ...append('README.md', j('Write to someone', '@example.com')) },
  { name: 'a personal email address', rule: 'email', ...append('src/ui/text.js', j('// ', 'a.person', '@gmail', '.com')) },
  ...['rules-' + 'spec', 'engine-' + 'api', 'balance-' + 'report', 'art-' + 'audit', 'analytics-' + 'events', 'qa-' + 'report', 'ga-' + 'setup', 'sim-' + 'notes', 'traces-' + 'v4', 'victorian-' + 'animals', 'web-game-' + 'docs', 'deleg' + 'ate', 'sim' + 'run', 'Base' + 'Bot3', 'Smart' + 'Bot3'].map((w) => ({ name: `internal name "${w}"`, rule: 'internal-doc', ...append('src/ui/text.js', `// ${w} says so`) })),
  { name: j('task label (T, a number and a letter)'), rule: 'task-label', ...append('src/ui/text.js', j('// done in T', '2b')) },
  { name: j('worker level "ru', 'ng"'), rule: 'task-framing', ...append('src/ui/text.js', j('// this is a ru', 'ng 3 job')) },
  { name: j("old title \"Panda's Coun", 'ter"'), rule: 'old-title-caps', ...append('README.md', j('Panda\'s Coun', 'ter is a game.')) },
  { name: j('old title "Curios', 'ity Shop"'), rule: 'old-title', ...append('README.md', j('The Curios', 'ity Shop')) },
  { name: j('retired word "qui', 'll"'), rule: 'old-title', ...append('src/ui/text.js', j('// the qui', 'll suit')) },
  { name: j('retired word "coun', 'ter card"'), rule: 'old-title', ...append('src/ui/text.js', j('// a coun', 'ter card')) },
  { name: j('retired "40', '-card"'), rule: 'old-title', ...append('README.md', j('the 40', '-card game')) },
  { name: j('retired "1s ', 'to 10s"'), rule: 'old-title', ...append('README.md', j('plays with the 1s ', 'to 10s')) },
  { name: j('retired "in the ', 'box"'), rule: 'old-title', ...append('README.md', j('stays in the ', 'box')) },
  ...['Ad' + 'a', 'B' + 'en', 'Co' + 'ra', 'D' + 'ev'].map((w) => ({ name: `old example name "${w}"`, rule: 'personal-name', ...append('README.md', `${w} leads.`) })),
  { name: j('DE', 'CK as a rules switch'), rule: 'deck-switch', ...append('src/ui/text.js', j('// the DE', 'CK switch')) },
  { name: j('dec', 'k-48 code'), rule: 'old-title', ...append('src/ui/text.js', j('// rules code dec', 'k-48')) },
  { name: 'another personal name', rule: 'personal-name', ...append('README.md', j('Thanks to Ju', 'an for the idea.')) },
  { name: 'the designer\'s first name alone', rule: 'first-name', ...append('src/ui/text.js', j('// De', 'an said so')) },
  { name: 'a surname alone', rule: 'first-name', ...append('README.md', j('Mor', 'ris wrote it.')) },
  { name: 'a file over 500 KB (binary)', rule: 'size', make: () => ({ file: 'assets/big-picture.png', data: Buffer.alloc(586 * 1024, 7) }) },
  { name: 'a second PDF over 500 KB beside the rule book', rule: 'size', make: () => ({ file: 'rules/other-rules.pdf', data: Buffer.alloc(600 * 1024, 7) }) },
  { name: 'the rule book copied under another name', rule: 'size', make: () => ({ file: 'rules/copy-of-rules.pdf', data: fs.readFileSync(path.join(ROOT, 'rules', 'pandas-parlour-rule-book-v5.pdf')) }) },
  { name: 'CRLF line endings', rule: 'line-endings', file: 'src/ui/text.js', apply: (t) => t.replace(/\n/g, '\r\n') },
  { name: j('an unfilled {', '{TOKEN}}'), rule: 'token', ...append('index.html', j('<!-- {{', 'GAME_NAME}} -->')) },
  { name: j('a TO', 'DO(game) marker'), rule: 'todo-game', ...append('src/ui/text.js', j('// TO', 'DO(game): finish')) },
  { name: j('a TO', 'DO note'), rule: 'task-framing', ...append('src/ui/text.js', j('// TO', 'DO: tidy')) },
  { name: 'a file name with a space and capitals', rule: 'file-name', make: () => ({ file: 'rules/Second Rule Book.txt', data: 'x\n' }) },
  { name: 'a leak inside a fixture file', rule: 'email', file: 'tests/fixtures/worked-example-v2.json', apply: (t) => t.replace('{', j('{"note":"a.person', '@gmail', '.com",')) },
  { name: 'a leak inside the QA script', rule: 'local-path', ...append('tests/qa/qa-run.mjs', j('// C:', '\\Users\\someone\\x')) },
  { name: 'an absolute path in assets/manifest.json', rule: 'local-path', file: 'assets/manifest.json', apply: (t) => t.replace('"file":', j('"file": "C:', '/Temp/a.png", "x":')) },
  { name: 'a secret-looking key', rule: 'secret', ...append('src/ui/text.js', j('// ', 'gh', 'p_', 'abcdefghijklmnopqrstuvwxyz0123456789')) },
  { name: 'a leak in a CSS file', rule: 'sync-folder', ...append('style.css', j('/* One', 'Drive */')) },
  { name: 'a leak in index.html', rule: 'email', ...append('index.html', j('<!-- ', 'x@y', '.org -->')) },
];

const clean = sweep();
const rows = [{ name: 'the clean copy', rule: '(none)', expect: 0, code: clean.code, fired: clean.code === 0, ok: clean.code === 0 }];
// a control: the one allowed address is still allowed
{
  const f = path.join(SCRATCH, 'README.md');
  const keep = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, `${keep}\nWrite to info@wombatgamefactory.com or the 'Game design: ${j('De', 'an')} ${j('Mor', 'ris')}' line.\n`);
  const r = sweep();
  rows.push({ name: 'control: the public address and the credit stay allowed', rule: '(none)', expect: 0, code: r.code, fired: r.code === 0, ok: r.code === 0 });
  fs.writeFileSync(f, keep);
}
for (const p of PLANTS) {
  let file; let restore;
  if (p.make) {
    const m = p.make();
    file = path.join(SCRATCH, m.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, m.data);
    restore = () => fs.rmSync(file, { force: true });
  } else {
    file = path.join(SCRATCH, p.file);
    const keep = fs.readFileSync(file);
    fs.writeFileSync(file, p.apply(keep.toString('utf8')));
    restore = () => fs.writeFileSync(file, keep);
  }
  const r = sweep();
  restore();
  const fired = r.code === 1 && new RegExp(`\\[${p.rule}\\]`).test(r.out);
  rows.push({ name: p.name, rule: p.rule, expect: 1, code: r.code, fired, ok: fired });
}
const after = sweep();
rows.push({ name: 'the copy again after every plant was removed', rule: '(none)', expect: 0, code: after.code, fired: after.code === 0, ok: after.code === 0 });
fs.rmSync(SCRATCH, { recursive: true, force: true });

const w = Math.max(...rows.map((r) => r.name.length));
console.log(`${'planted'.padEnd(w)}  expect  got  rule that fired`);
for (const r of rows) console.log(`${r.name.padEnd(w)}  ${String(r.expect).padStart(6)}  ${String(r.code).padStart(3)}  ${r.rule.padEnd(14)} ${r.ok ? 'ok' : 'MISSED'}`);
const missed = rows.filter((r) => !r.ok);
console.log(`\nsweep-plant: ${rows.length - missed.length} of ${rows.length} as expected${missed.length ? `; ${missed.length} MISSED` : ''}`);
process.exit(missed.length ? 1 : 0);
