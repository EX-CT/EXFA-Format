import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromFiles, openFolder, sameText, syncFolder, toFiles, type FolderIO, type Library, type Prefer } from '../src/index.js';

type Obj = Record<string, any>;
interface Case {
  name: string; start: Obj; outside?: { write?: Obj; remove?: string[] }; edits?: Obj[]; prefer?: Prefer; error?: string;
  files?: Record<string, string | null>; written?: string[]; removed?: string[]; problems?: [string, string][]; conflicts?: [string, string, string][];
  notes?: Record<string, string | null>; folders?: Record<string, string>; characters?: Record<string, string>; extra?: Obj; raw?: Record<string, string>;
}
const cases = JSON.parse(readFileSync(new URL('../../fixtures/folder.json', import.meta.url), 'utf8')) as Case[];
const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

/** A file system that ignores case, like the ones of Windows and macOS. */
function memory(files: Obj) {
  const disk = new Map<string, { path: string; text: string }>();
  const io: FolderIO = {
    list: async () => [...disk.values()].map((file) => ({ ...file })),
    read: async (path) => disk.get(path.toLowerCase())?.text ?? null,
    write: async (path, value) => { const held = disk.get(path.toLowerCase()); disk.set(path.toLowerCase(), { path: held?.path ?? path, text: value }); },
    remove: async (path) => { disk.delete(path.toLowerCase()); },
  };
  for (const [path, value] of Object.entries(files)) disk.set(path.toLowerCase(), { path, text: text(value) });
  return { io, disk, paths: () => [...disk.values()].map((file) => file.path).sort(), at: (path: string) => disk.get(path.toLowerCase())?.text };
}
const edit = (library: Library, edits: Obj[] = []): Library => {
  const result = structuredClone(library) as Obj;
  for (const { op, kind, id, value, values } of edits) {
    if (op === 'delete') delete result[kind][id];
    else if (op === 'put') result[kind][id] = structuredClone(value);
    else Object.assign(result[kind][id], values);
  }
  return result as Library;
};

describe('library folder', () => {
  it.each(cases.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
    const { io, disk, paths, at } = memory(item.start);
    const base = await openFolder(io);
    for (const path of item.outside?.remove ?? []) disk.delete(path.toLowerCase());
    for (const [path, value] of Object.entries(item.outside?.write ?? {})) disk.set(path.toLowerCase(), { path, text: text(value) });
    const before = JSON.stringify([...disk]);
    const mine = edit(base.library, item.edits);
    if (item.error) {
      await expect(syncFolder(io, base, mine, item.prefer)).rejects.toMatchObject({ code: item.error });
      expect(JSON.stringify([...disk])).toBe(before);
      return;
    }
    const result = await syncFolder(io, base, mine, item.prefer);
    const { library } = result.folder;
    expect(paths()).toEqual(Object.keys(item.files!).sort());
    for (const [path, name] of Object.entries(item.files!)) if (name !== null) expect(JSON.parse(at(path)!.replace(/^\ufeff/, '')).name, path).toBe(name);
    if (item.written) expect([...result.written].sort()).toEqual([...item.written].sort());
    if (item.removed) expect([...result.removed].sort()).toEqual([...item.removed].sort());
    expect(result.folder.problems.map((problem) => [problem.path, problem.code])).toEqual(item.problems ?? []);
    expect(result.conflicts.map((conflict) => [conflict.kind, conflict.id, conflict.kept])).toEqual(item.conflicts ?? []);
    for (const [id, notes] of Object.entries(item.notes ?? {})) { expect(library.fits[id], id).toBeDefined(); expect(library.fits[id]!.notes ?? null).toBe(notes); }
    for (const [id, folder] of Object.entries(item.folders ?? {})) expect(library.fits[id]!.folder).toBe(folder);
    if (item.characters) expect(Object.fromEntries(Object.entries(library.characters).map(([id, value]) => [id, value.name]))).toEqual(item.characters);
    for (const [key, value] of Object.entries(item.extra ?? {})) expect(library[key]).toEqual(value);
    for (const [path, value] of Object.entries(item.raw ?? {})) expect(at(path)).toBe(value);

    // Saving again changes nothing, and a fresh start sees the same library.
    const again = await syncFolder(io, result.folder, library);
    expect([again.written, again.removed, again.conflicts]).toEqual([[], [], []]);
    if (!item.problems) expect((await openFolder(io)).library).toEqual(library);
  });

  it('starts again when a file changes between reading and writing', async () => {
    const { io, disk } = memory(cases[0]!.start);
    const base = await openFolder(io);
    let raced = false;
    const racing: FolderIO = { ...io, read: async (path) => {
      if (!raced) { raced = true; const file = disk.get('merlin.b.exfa.json')!; file.text = file.text.replace('"Merlin"', '"Merlin outside"'); disk.get('pvp/rifter.a.exfa.json')!.text += ' '; }
      return io.read(path);
    } };
    const result = await syncFolder(racing, base, edit(base.library, [{ op: 'set', kind: 'fits', id: 'a', values: { notes: 'mine' } }]));
    expect(result.folder.library.fits.a!.notes).toBe('mine');
    expect(result.folder.library.fits.b!.name).toBe('Merlin outside');
  });

  it('gives up when the folder never settles, and never loses the outside text', async () => {
    const { io, disk } = memory(cases[0]!.start);
    const base = await openFolder(io);
    const busy: FolderIO = { ...io, read: async (path) => { disk.get('pvp/rifter.a.exfa.json')!.text += ' '; return io.read(path); } };
    await expect(syncFolder(busy, base, edit(base.library, [{ op: 'set', kind: 'fits', id: 'a', values: { notes: 'mine' } }]))).rejects.toMatchObject({ code: 'FOLDER_BUSY' });
    expect(disk.get('pvp/rifter.a.exfa.json')!.text).not.toContain('mine');
  });

  it('writes new content before it removes the old file', async () => {
    const { io, disk } = memory(cases[0]!.start);
    const base = await openFolder(io);
    const crash: FolderIO = { ...io, remove: async () => { throw new Error('power cut'); } };
    await expect(syncFolder(crash, base, edit(base.library, [{ op: 'set', kind: 'fits', id: 'a', values: { name: 'Wolf', modified: '2026-12-05T00:00:00.000Z' } }]))).rejects.toThrow('power cut');
    const after = await openFolder(io);
    expect(disk.size).toBe(4);
    expect(after.library.fits.a!.name).toBe('Wolf');
    expect(after.problems.map((problem) => problem.code)).toEqual(['DUPLICATE_ID']);
  });

  it('exports over an existing library without removing what is only there', async () => {
    const { io, paths } = memory(cases[0]!.start);
    const mine = fromFiles([{ path: 'Wolf.a.exfa.json', text: text({ format: 'exfa/fit@1', id: 'a', name: 'Wolf', fit: {} }) }]);
    const result = await syncFolder(io, null, mine, 'mine');
    expect(paths()).toEqual(['Merlin.b.exfa.json', 'Wolf.a.exfa.json', 'library.exfa.json']);
    expect(Object.keys(result.folder.library.fits).sort()).toEqual(['a', 'b']);
  });

  it('writes the same files as toFiles into an empty folder', async () => {
    const library = JSON.parse(readFileSync(new URL('../../fixtures/library.json', import.meta.url), 'utf8')) as Library;
    const { io, disk } = memory({});
    await syncFolder(io, null, library);
    const files = toFiles(library);
    expect([...disk.values()].map((file) => file.path).sort()).toEqual(files.map((file) => file.path).sort());
    for (const file of files) if (file.path !== 'library.exfa.json') expect(sameText(disk.get(file.path.toLowerCase())!.text, file.text)).toBe(true);
  });
});
