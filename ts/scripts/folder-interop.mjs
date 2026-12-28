// Rust writes a library folder, TypeScript renames a fit in it, Rust reads it back: node scripts/folder-interop.mjs
// (after `npm run build`; needs cargo).
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openFolder, syncFolder } from '../dist/index.js';

const root = await mkdtemp(join(tmpdir(), 'exfa-interop-'));
const rust = (step) => execFileSync('cargo', ['test', '--quiet', '--locked', '--test', 'folder', 'interop', '--', '--ignored', '--exact'],
  { cwd: fileURLToPath(new URL('../../rust', import.meta.url)), env: { ...process.env, EXFA_INTEROP_DIR: root, EXFA_INTEROP_STEP: step }, stdio: ['ignore', 'ignore', 'inherit'] });
const io = {
  list: async () => Promise.all((await readdir(root, { recursive: true })).filter((path) => path.endsWith('.json'))
    .map(async (path) => ({ path: path.replaceAll('\\', '/'), text: await readFile(join(root, path), 'utf8') }))),
  read: (path) => readFile(join(root, path), 'utf8').catch(() => null),
  write: async (path, text) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(`${join(root, path)}.exfa-tmp`, text); await rename(`${join(root, path)}.exfa-tmp`, join(root, path)); },
  remove: (path) => rm(join(root, path)),
};
try {
  rust('write');
  const base = await openFolder(io);
  const mine = structuredClone(base.library);
  mine.fits['app-basic'].name = 'From TypeScript';
  const { written, removed, conflicts } = await syncFolder(io, base, mine);
  if (written.length !== 1 || removed.length !== 1 || conflicts.length || base.problems.length) throw new Error(`unexpected changes: ${JSON.stringify({ written, removed, conflicts, problems: base.problems })}`);
  rust('read');
  console.log('Rust and TypeScript read and write the same library folder.');
} finally { await rm(root, { recursive: true, force: true }); }
