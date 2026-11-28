// sweep.mjs - publication sweep: scans every file that would be published (tracked files plus
// untracked files that are not ignored; every file under the folder when it is not a git checkout)
// and fails if something that should not go public is in them. Run before the repo is made public
// and after any large edit: `npm run sweep` (strict).
//
// It fails on:
//   - local Windows paths, home-folder paths and cloud-sync folder names
//   - email addresses in text files (GitHub no-reply addresses are allowed)
//   - names of internal documents, tools and the build process (specs, reports, ledgers, task labels, the
//     reference simulator's class names, the CPU-budget launcher)
//   - the game's old titles and retired words (see the old-title rules below)
//   - personal names other than the credit "Dean Morris" and the four default seat names
//   - API keys and tokens
//   - any file over 500 KB, except the one rule book PDF that src/game-config.js links to
//   - file names with spaces or upper-case letters, and folders that must never be tracked
//   - absolute or Windows paths inside assets/manifest.json
//   - CRLF line endings in the git index (the repo is LF; .gitattributes sets eol=lf) or in the working tree
//
// `--strict` is the launch check: it ALSO fails on every remaining marker left over from the starter code and
// every unfilled {{TOKEN}}. `npm run sweep` is strict.
//
// The patterns are written in pieces (see `w()`), so this file does not trip its own rules and is itself
// swept. Binary files are checked for size only: their text cannot be searched here, so anything inside a
// PDF or an image (a credits page) has to be checked by hand.
//
// Usage: node tests/qa/sweep.mjs [--root=<dir>] [--strict]   (exit 1 when anything is found)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const rootArg = process.argv.find((a) => a.startsWith('--root='));
const ROOT = path.resolve(rootArg ? rootArg.slice(7) : path.join(HERE, '..', '..'));
const STRICT = process.argv.includes('--strict');

const MAX_BYTES = 500 * 1024;
// The printed rule book is allowed to be large, on purpose, and only that one file: the one src/game-config.js links to.
// Another PDF, or a large file under another name, is reported.
const RULEBOOK = (() => {
  try {
    const m = /RULEBOOK_URL\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'src', 'game-config.js'), 'utf8'));
    return m ? m[1] : '';
  } catch { return ''; }
})();
const EMAIL_ALLOW = ['info@wombatgamefactory.com']; // the public contact address, exact match only; any other email still fails
const SLICE = 4000; // longest stretch of one line that a pattern is run over at a time
const w = (...parts) => parts.join(''); // keeps a pattern from matching its own source line

const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.pdf', '.woff', '.woff2', '.ttf', '.zip', '.mp3', '.mp4']);

// Personal names that must not appear (whole words, case-sensitive). The four default seat names are allowed on
// purpose and are not in this list. The credit's own first name is checked by its own rule below.
const NAMES = [
  'A_da B_en C_ora D_ev A_nn A_nna B_o C_y M_ia S_am',
  'K_im A_lex B_ob Z_oe A_my T_om J_oe J_im S_ue T_im',
  'T_ed D_an E_va I_vy R_ob R_oy S_id U_na A_lice C_arol',
  'D_ave E_rin F_rank G_race H_enry I_sla J_ack K_ate L_ucy N_ina',
  'O_lga P_ete R_osa S_ara T_ess J_uan H_ernández H_ernandez',
].join(' ').replace(/_/g, '').split(' ');

const TEXT_RULES = [
  { id: 'local-path', re: new RegExp(`\\b[A-Za-z]:\\\\[A-Za-z0-9_.$-]|\\b[A-Za-z]:/[A-Za-z0-9_.$-]|${w('C:', '/Users')}|${w('/Users', '/')}[a-z]|${w('/home', '/')}[a-z]|${w('%USER', 'PROFILE%')}|${w('%APP', 'DATA%')}`), why: 'a local Windows or home-folder path (any drive letter, either slash)' },
  { id: 'sync-folder', re: new RegExp(`${w('Drop', 'box')}|${w('One', 'Drive')}|${w('Google ', 'Drive')}`, 'i'), why: 'a cloud-sync folder name' },
  { id: 'email', re: /[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/, why: 'an email address' },
  {
    id: 'internal-doc',
    re: new RegExp(['rules-' + 'spec', 'rules ' + 'spec', 'engine-' + 'api', 'engine ' + 'api', 'balance-' + 'report', 'art-' + 'audit', 'qa-' + 'report', 'analytics-' + 'events', 'ga-' + 'setup', 'google-analytics-' + 'setup',
      'sim-' + 'notes', 'traces-' + 'v', 'victorian-' + 'animals', 'web-game-' + 'docs', 'concept[ -]v[0-9]', 'concept ' + '§', 'concept ' + 'section', 'concept-' + 'section', 'spec ' + '§', 'spec ' + 'section',
      'deleg' + 'ate', 'tasks' + '/', '\\bled' + 'ger\\b', '\\bhand' + 'off\\b', '[a-z0-9_-]{3,}\\.p' + 'y\\b', '\\brun' + 'gs?\\b', 'pc-' + 'health', 'sim' + 'run', 'Base' + 'Bot3', 'Smart' + 'Bot3',
      ].join('|'), 'i'),
    why: 'the name of an internal document or tool, or of the build process',
  },
  // A task number followed by a letter. Case-sensitive; a bare number is left alone because it is a card code in the tests.
  { id: 'task-label', re: /\bT[0-9]{1,2}[a-z]\b/, why: 'a task label (a task number with a letter)' },
  { id: 'doc-section', re: new RegExp(`${w('§', '')}[0-9]`), why: 'a section reference to an internal document' },
  {
    id: 'task-framing',
    re: new RegExp([`\\b${w('man', 'ager')}\\b`, `\\bnext ${w('wor', 'ker')}\\b`, `\\b${w('wor', 'ker')}s? (?:should|must|will|needs? to|wires?)\\b`, `\\bsub-?${w('ag', 'ent')}s?\\b`,
      `\\bthe ${w('des', 'igner')}(?:'s)? (?:asked|wants|wanted|said|ruled|decided|rule|ruling|call|decision)\\b`, `\\b${w('wayf', 'inder')}\\b`, `\\bticket [A-Z0-9-]+`,
      `\\bQuestions for\\b`, `\\b${w('De', 'an')}'s (?:decision|answer|choice|ruling)`, `\\b${w('De', 'an')} (?:approved|chose|decided|asked|wants)\\b`, `\\b${w('TO', 'DO')}\\b(?!\\(game\\))`, `\\b${w('FIX', 'ME')}\\b`,
      `\\b${w('ru', 'ng')}s?\\b`, `\\bwork ${w('ing', '')}[ -]process\\b`].join('|')),
    why: 'working-process language (hand-over notes, to-dos, worker levels)',
  },
  {
    // The old titles and retired words, in any case.
    id: 'old-title',
    re: new RegExp([`${w('Curios', 'ity')} ${w('Sh', 'op')}`, `\\b${w('qui', 'lls?')}\\b`, `${w('coun', 'ter')} ${w('ca', 'rd')}\\b`, `${w('40', '-card')}`, `${w('40', ' card')}`, `${w('1s ', 'to 10s')}`,
      `${w('in the ', 'box')}`, `${w('deck', '-48')}`].join('|'), 'i'),
    why: 'an old title or a retired word',
  },
  // The old title as a title (capitals); the lower-case phrase "the panda's counter" is the counter on the table.
  { id: 'old-title-caps', re: new RegExp(`Panda['’]?s ${w('Coun', 'ter')}`), why: 'the old title' },
  // The retired rules switch: the upper-case word only (a lower-case "deck" is ordinary English), and its old code.
  { id: 'deck-switch', re: new RegExp(`\\b${w('DE', 'CK')}\\b|\\b${w('deck', '-40')}\\b`), why: 'the retired rules switch for the deck size' },
  { id: 'personal-name', re: new RegExp(`\\b(?:${NAMES.join('|')})\\b`), why: 'a personal name (only the credit and the four default seat names may appear)' },
  { id: 'first-name', re: new RegExp(`\\b${w('De', 'an')}\\b(?! ${w('Mor', 'ris')})|(?<!${w('De', 'an')} )\\b${w('Mor', 'ris')}\\b`), why: 'a personal name (only the credit "Game design" line may name the designer)' },
  { id: 'secret', re: new RegExp(`${w('AI', 'za')}[0-9A-Za-z_-]{30,}|${w('gh', 'p_')}[0-9A-Za-z]{30,}|${w('github_', 'pat_')}[0-9A-Za-z_]{30,}|${w('s', 'k-')}[0-9A-Za-z]{30,}|${w('xo', 'x')}[bp]-[0-9A-Za-z-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----`), why: 'something that looks like a secret key' },
];

// Launch-only rules (--strict). Files that talk ABOUT the markers are left out.
const STRICT_SKIP = new Set(['tests/qa/sweep.mjs']);
const STRICT_RULES = [
  { id: 'todo-game', re: new RegExp(`${w('TO', 'DO')}\\(game\\)`), why: 'a marker left from the starter code: finish or remove it' },
  { id: 'token', re: /\{\{[A-Z_]+\}\}/, why: 'an unfilled {{TOKEN}}' },
];

function git(...a) {
  return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
}

function list() {
  try {
    // Only when ROOT is itself the top of a git checkout (a folder inside someone else's repo is walked instead).
    const top = path.resolve(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
    if (top.toLowerCase() !== ROOT.toLowerCase()) throw new Error('not the top of a checkout');
    const files = [...new Set([...git('ls-files'), ...git('ls-files', '-o', '--exclude-standard')])];
    return { files, source: 'git ls-files (tracked + untracked, not ignored)', isGit: true };
  } catch {
    const out = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!['.git', 'node_modules'].includes(e.name) && rel !== 'tests/tmp') walk(rel); } else out.push(rel);
      }
    };
    walk('');
    return { files: out, source: 'directory walk (not a git checkout)', isGit: false };
  }
}

const { files, source, isGit } = list();
const findings = [];
const add = (file, line, rule, why, excerpt = '') => findings.push({ file, line, rule, why, excerpt: String(excerpt).trim().slice(0, 140) });
let scanned = 0; let binaries = 0;

// What git will publish: the index must hold LF, whatever the working tree says (Windows checkouts convert).
if (isGit) {
  try {
    for (const row of git('ls-files', '--eol')) {
      const m = row.match(/^i\/(\S+)\s+w\/\S+\s+attr\/[^\t]*\t(.+)$/);
      if (m && (m[1] === 'crlf' || m[1] === 'mixed')) add(m[2], 0, 'line-endings', `committed with ${m[1].toUpperCase()} line endings (the repo is LF)`);
    }
  } catch { /* old git: skip */ }
}

for (const file of files.sort()) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) continue; // tracked but deleted in the working tree
  const size = fs.statSync(full).size;
  const allowedBig = RULEBOOK !== '' && file === RULEBOOK;
  if (size > MAX_BYTES && !allowedBig) add(file, 0, 'size', `larger than ${MAX_BYTES / 1024} KB (${Math.round(size / 1024)} KB)`);
  if (/\s/.test(file)) add(file, 0, 'file-name', 'a space in the file name');
  if (/[A-Z]/.test(file) && !/^(README|LICENSE)(\.md)?$/.test(file)) add(file, 0, 'file-name', 'upper-case letters in the path (GitHub Pages is case-sensitive; keep names lower-case)');
  if (/(^|\/)(node_modules|bug-reports|test-results|tmp)\//.test(file) || /\.log$/.test(file)) add(file, 0, 'tracked-junk', 'a folder or file type that should be ignored, not published');

  if (size > MAX_BYTES && !allowedBig) continue; // reported above; no point searching a file that cannot be published
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(full);
  const isBinary = BINARY_EXT.has(ext) || buf.subarray(0, 8000).includes(0);
  if (isBinary) { binaries++; continue; }
  scanned++;
  const raw = buf.toString('utf8');
  if (raw.includes('\r')) add(file, 0, 'line-endings', 'CRLF line endings in the working copy (the repo is LF)');
  const lines = raw.split(/\r?\n/);
  const rules = STRICT && !STRICT_SKIP.has(file) ? [...TEXT_RULES, ...STRICT_RULES] : TEXT_RULES;
  lines.forEach((text, i) => {
    // A very long line (minified or generated data) is searched in overlapping slices: the email
    // pattern backtracks badly on a long run of word characters.
    const slices = [];
    for (let at = 0; at === 0 || at < text.length; at += SLICE - 256) slices.push(text.slice(at, at + SLICE));
    for (const rule of rules) {
      if (rule.skip && rule.skip.has(file)) continue;
      if (rule.skipPath && rule.skipPath.test(file)) continue;
      for (const part of slices) {
        const subject = rule.id === 'email' ? EMAIL_ALLOW.reduce((t, a) => t.replace(new RegExp(`(?<![A-Za-z0-9._%+-])${a.replace(/[.]/g, '\\.')}(?![A-Za-z0-9-]|\\.[A-Za-z])`, 'g'), ' '), part) : part;
        if (rule.re.test(subject)) { add(file, i + 1, rule.id, rule.why, part); break; }
      }
    }
  });
  if (file === 'assets/manifest.json') {
    const strings = [];
    const visit = (v, key) => { if (typeof v === 'string') strings.push([key, v]); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, k); };
    try { visit(JSON.parse(raw), ''); } catch (e) { add(file, 0, 'manifest', `not valid JSON: ${e.message}`); }
    for (const [k, v] of strings) {
      if (/^([A-Za-z]:[\\/]|[\\/])/.test(v) || /\\/.test(v)) add(file, 0, 'manifest-path', `"${k}" holds an absolute or Windows path`, v);
    }
  }
}

if (findings.length) {
  console.log(`sweep${STRICT ? ' (strict)' : ''}: ${findings.length} finding(s) in ${source}:\n`);
  for (const f of findings) console.log(`  ${f.file}${f.line ? `:${f.line}` : ''}  [${f.rule}] ${f.why}${f.excerpt ? `\n      ${f.excerpt}` : ''}`);
  console.log('\nsweep: FAILED');
  process.exit(1);
}
console.log(`sweep${STRICT ? ' (strict)' : ''}: OK. ${files.length} files from ${source}: ${scanned} text files searched, ${binaries} binary files checked for size only.`);
console.log('sweep: binary files (PDF, images) are not searched for text; check any credits page by eye.');
