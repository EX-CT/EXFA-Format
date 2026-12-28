// A library stored as a folder: read it without losing anything, and write back only what changed.
// The rules are in docs/library-folder.md; rust/src/folder.rs implements the same ones.
import { cleanPath, FOLDER_FILE, folderFile, folderText, fitText, groupText, GROUP_DIR, INDEX_PATH, indexText, PathTable, safeFolder, safeSegment, SERIES_DIR, seriesText, type FormatFile } from './files.js';
import { migrateFitDocument } from './migrate.js';
import { FormatError, type FitDocument, type FolderInfo, type Group, type Library, type Series } from './types.js';

export type FolderProblemCode =
  | 'UNSAFE_PATH' | 'INVALID_LIBRARY_INDEX' | 'INVALID_FIT_DOCUMENT' | 'INVALID_GROUP' | 'INVALID_SERIES' | 'INVALID_FOLDER' | 'MISSING_FIT_ID'
  | 'MISSING_GROUP_ID' | 'MISSING_SERIES_ID' | 'UNSUPPORTED_VERSION' | 'NOT_A_FIT' | 'DUPLICATE_ID';
/** A file that is not part of the loaded library. It is never written or removed. */
export interface FolderProblem { path: string; code: FolderProblemCode; message: string; id?: string }

/** What is on disk: the library, and which file holds what. Keep it as the base of the next `syncFolder`. */
export interface LibraryFolder {
  library: Library;
  /** Text of every file of the library as last read or written. */
  texts: Record<string, string>;
  fitPaths: Record<string, string>;
  groupPaths: Record<string, string>;
  seriesPaths: Record<string, string>;
  /** Of `folder_info`, by folder. */
  infoPaths: Record<string, string>;
  problems: FolderProblem[];
}

export type FolderChange =
  /** `expect` is the text the file must still have, or null when it must not exist yet. */
  | { op: 'write'; path: string; text: string; expect: string | null }
  | { op: 'remove'; path: string; expect: string };

export type RecordKind = 'fits' | 'groups' | 'series' | 'folder_info' | 'characters' | 'damage_patterns' | 'target_profiles' | 'scenarios' | 'fleets' | 'library';
/** A record changed both on disk and in memory. `kept` says which one the merged library has; the other one is here. */
export interface LibraryConflict { kind: RecordKind; id: string; kept: 'disk' | 'mine'; disk: unknown; mine: unknown }
/** Which side wins when both changed: the disk (default), memory, or the later `modified`. */
export type Prefer = 'disk' | 'mine' | 'newer';

const MAPS = ['fits', 'groups', 'series', 'folder_info', 'characters', 'damage_patterns', 'target_profiles', 'scenarios', 'fleets'] as const;
const LIBRARY_KEYS: string[] = ['format', 'folders', ...MAPS];
type Obj = Record<string, unknown>;
/** Documents with a directory of their own, named after their id. files.ts and this file import each other, so `dir` is read late. */
const FILED = [
  { map: 'groups', paths: 'groupPaths', dir: () => GROUP_DIR, format: 'exfa/group', code: 'GROUP', lists: ['actors', 'relations'],
    path: (paths: PathTable, id: string) => paths.group(id), text: (value: unknown) => groupText(value as Group) },
  { map: 'series', paths: 'seriesPaths', dir: () => SERIES_DIR, format: 'exfa/series', code: 'SERIES', lists: ['members', 'relations'],
    path: (paths: PathTable, id: string) => paths.series(id), text: (value: unknown) => seriesText(value as Series) },
] as const;
const isObject = (value: unknown): value is Obj => value !== null && typeof value === 'object' && !Array.isArray(value);
const record = <T>(value: unknown): Record<string, T> => (isObject(value) ? value : {}) as Record<string, T>;
const own = <T>(map: Record<string, T>, key: string): T | undefined => (Object.hasOwn(map, key) ? map[key] : undefined);
const normalText = (text: string) => text.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
/** Same file content, whatever an editor or Git did to the line ends. */
export const sameText = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : normalText(a) === normalText(b));

export function emptyLibraryFolder(): LibraryFolder {
  return {
    library: { format: 'exfa/library@1', folders: [], fits: {}, characters: {}, damage_patterns: {}, target_profiles: {}, scenarios: {}, fleets: {}, groups: {}, series: {}, folder_info: {} },
    texts: {}, fitPaths: {}, groupPaths: {}, seriesPaths: {}, infoPaths: {}, problems: [],
  };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}
const key = (value: unknown) => (value === undefined ? undefined : JSON.stringify(canonical(value)));
/** `folder: ''` and no folder are the same thing, and a folder is compared as the directory it maps to. */
const comparable = (kind: RecordKind, value: unknown): unknown => {
  if (kind !== 'fits' || !isObject(value)) return value;
  const { folder, ...rest } = value;
  return { ...rest, folder: safeFolder(folder as string | undefined) };
};
const same = (kind: RecordKind, a: unknown, b: unknown) => a === b || key(comparable(kind, a)) === key(comparable(kind, b));

function parse(text: string, code: FolderProblemCode, path: string): Obj {
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\ufeff/, '')); } catch (error) { throw new FormatError(code, `${path}: ${(error as Error).message}`); }
  if (!isObject(value)) throw new FormatError(code, `${path}: not a JSON object`);
  return value;
}

/** Reads the files of a library folder. Never throws: what cannot be read is listed in `problems` and left alone. */
export function readFolder(files: FormatFile[]): LibraryFolder {
  const folder = emptyLibraryFolder();
  const { library, problems } = folder;
  const report = (path: string, error: unknown, id?: string) => problems.push({
    path, code: (error as FormatError).code as FolderProblemCode, message: (error as Error).message, ...(id ? { id } : {}),
  });
  const cleaned: FormatFile[] = [];
  for (const file of files) {
    try { cleaned.push({ path: cleanPath(file.path), text: file.text }); } catch (error) { report(file.path, error); }
  }
  cleaned.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const index = cleaned.find((file) => file.path === INDEX_PATH);
  if (index) {
    try {
      const value = parse(index.text, 'INVALID_LIBRARY_INDEX', INDEX_PATH);
      if (value.format !== 'exfa/library-index@1') {
        const newer = typeof value.format === 'string' && /^exfa\/library-index@\d+$/.test(value.format);
        throw new FormatError(newer ? 'UNSUPPORTED_VERSION' : 'INVALID_LIBRARY_INDEX', `${INDEX_PATH}: unsupported format ${String(value.format)}`);
      }
      library.folders = [...new Set((Array.isArray(value.folders) ? value.folders : []).filter((item): item is string => typeof item === 'string')
        .map((item) => item.split('/').map((part) => part.trim()).filter(Boolean).join('/')).filter(Boolean))];
      for (const name of MAPS) if (name !== 'fits' && name !== 'series' && name !== 'folder_info') (library as Obj)[name] = record(value[name]);
      for (const [name, item] of Object.entries(value)) if (!LIBRARY_KEYS.includes(name)) library[name] = item;
      folder.texts[INDEX_PATH] = index.text;
    } catch (error) { report(INDEX_PATH, error); }
  }

  const duplicate = (path: string, id: string, winner: string) =>
    report(path, new FormatError('DUPLICATE_ID', `${path} has the same id as ${winner}`), id);
  /** Later `modified` wins, then the file name that matches the document, then the first path. */
  const beats = (path: string, next: Obj, wanted: string, heldPath: string, held: Obj, heldWanted: string) => {
    const [a, b] = [next, held].map((item) => (typeof item.modified === 'string' ? item.modified : '')) as [string, string];
    if (a !== b) return a > b;
    return path === wanted && heldPath !== heldWanted;
  };
  for (const { path, text } of cleaned) {
    const parts = path.split('/');
    if (path === INDEX_PATH || parts.slice(0, -1).some((part) => part.startsWith('.'))) continue;
    try {
      if (parts.at(-1) === FOLDER_FILE) {
        const value = parse(text, 'INVALID_FOLDER', path);
        if (value.format !== 'exfa/folder@1') {
          if (typeof value.format === 'string' && /^exfa\/folder@\d+$/.test(value.format)) throw new FormatError('UNSUPPORTED_VERSION', `${path}: unsupported format ${value.format}`);
          continue;
        }
        const place = parts.slice(0, -1).map((part) => part.trim()).filter(Boolean).join('/');
        library.folder_info![place] = value as FolderInfo;
        folder.infoPaths[place] = path;
        folder.texts[path] = text;
        continue;
      }
      const filed = FILED.find(({ dir }) => parts[0]!.toLowerCase() === dir());
      if (filed && path.endsWith('.json') && !path.endsWith('.exfa.json')) {
        const value = parse(text, `INVALID_${filed.code}`, path);
        if (value.format !== `${filed.format}@1`) {
          if (typeof value.format === 'string' && value.format.startsWith(`${filed.format}@`) && /@\d+$/.test(value.format)) {
            throw new FormatError('UNSUPPORTED_VERSION', `${path}: unsupported format ${value.format}`);
          }
          continue;
        }
        const id = value.id;
        if (typeof id !== 'string' || !id) throw new FormatError(`MISSING_${filed.code}_ID`, `The document in ${path} has no id`);
        const document: Obj = { ...value, name: typeof value.name === 'string' ? value.name : id };
        for (const list of filed.lists) document[list] = Array.isArray(value[list]) ? value[list] : [];
        const records = library[filed.map] as Record<string, Obj>, paths = folder[filed.paths];
        const heldPath = own(paths, id);
        if (heldPath) {
          const wanted = filed.path(new PathTable(), id);
          if (!beats(path, document, wanted, heldPath, records[id]!, wanted)) { duplicate(path, id, heldPath); continue; }
          duplicate(heldPath, id, path);
          delete folder.texts[heldPath];
        }
        records[id] = document;
        paths[id] = path;
        folder.texts[path] = text;
        continue;
      }
      if (!path.endsWith('.exfa.json')) continue;
      const value = parse(text, 'INVALID_FIT_DOCUMENT', path);
      if (typeof value.format === 'string' && value.format.startsWith('exfa/') && value.format !== 'exfa/fit@1') {
        throw new FormatError(/^exfa\/fit@\d+$/.test(value.format) ? 'UNSUPPORTED_VERSION' : 'NOT_A_FIT', `${path}: ${value.format} is not a fit of this version`);
      }
      const document = migrateFitDocument(value);
      if (!document.id) throw new FormatError('MISSING_FIT_ID', `Fit document in ${path} has no id`);
      const parent = parts.slice(0, -1).map((part) => part.trim()).filter(Boolean).join('/');
      if (parent) document.folder = parent; else delete document.folder;
      const heldPath = own(folder.fitPaths, document.id);
      if (heldPath) {
        const held = library.fits[document.id]!;
        if (!beats(path, document, new PathTable().fit(document), heldPath, held, new PathTable().fit(held))) { duplicate(path, document.id, heldPath); continue; }
        duplicate(heldPath, document.id, path);
        delete folder.texts[heldPath];
      }
      library.fits[document.id] = document;
      folder.fitPaths[document.id] = path;
      folder.texts[path] = text;
    } catch (error) { report(path, error); }
  }
  return folder;
}

/** Three-way merge, record by record. `base` is what both sides started from (null: nothing in common).
 *  A change always beats a deletion, so nothing that was edited disappears. */
export function mergeLibraries(base: Library | null, disk: Library, mine: Library, prefer: Prefer = 'disk'): { library: Library; conflicts: LibraryConflict[] } {
  const conflicts: LibraryConflict[] = [];
  const pick = (kind: RecordKind, id: string, b: unknown, d: unknown, m: unknown): unknown => {
    if (same(kind, d, m) || same(kind, m, b)) return d;
    if (same(kind, d, b)) return m;
    let kept: 'disk' | 'mine';
    if (d === undefined || m === undefined) kept = d === undefined ? 'mine' : 'disk';
    else if (prefer === 'newer') kept = String(record<unknown>(m).modified ?? '') >= String(record<unknown>(d).modified ?? '') ? 'mine' : 'disk';
    else kept = prefer;
    conflicts.push({ kind, id, kept, disk: d, mine: m });
    return kept === 'disk' ? d : m;
  };
  const mergeMap = (kind: RecordKind, b: Obj, d: Obj, m: Obj, prefix = ''): Obj => {
    const result: Obj = {};
    for (const id of new Set([...Object.keys(d), ...Object.keys(m)])) {
      const value = pick(kind, `${prefix}${id}`, own(b, id), own(d, id), own(m, id));
      if (value !== undefined) result[id] = value;
    }
    return result;
  };
  const from = (base ?? emptyLibraryFolder().library) as Obj, left = disk as Obj, right = mine as Obj;
  const library: Obj = { format: 'exfa/library@1' };

  const folders = (value: Obj) => [...new Set((Array.isArray(value.folders) ? value.folders as string[] : []).map((item) => safeFolder(item)).filter(Boolean))];
  const fb = folders(from), fd = folders(left), fm = folders(right);
  library.folders = key(fm) === key(fb) ? fd : key(fd) === key(fb) ? fm
    : [...new Set([...fd, ...fm])].filter((item) => !fb.includes(item) || (fd.includes(item) && fm.includes(item)));
  for (const name of MAPS) library[name] = mergeMap(name, record(from[name]), record(left[name]), record(right[name]));
  for (const name of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (LIBRARY_KEYS.includes(name)) continue;
    const b = own(from, name), d = own(left, name), m = own(right, name);
    const value = isObject(d) && isObject(m) ? mergeMap('library', record(b), d, m, `${name}.`) : pick('library', name, b, d, m);
    if (value !== undefined) library[name] = value;
  }
  return { library: library as Library, conflicts };
}

/** Built-in records come with the program, not with the library. */
function userLibrary(library: Library): Library {
  const result: Obj = { ...library };
  for (const name of MAPS) {
    if (name === 'fits' || name === 'groups' || name === 'series' || name === 'folder_info') { result[name] = library[name] ?? {}; continue; }
    result[name] = Object.fromEntries(Object.entries(record<Obj>(library[name])).filter(([, value]) => value?.builtin !== true));
  }
  return result as Library;
}

/** The file changes that turn what is on disk into `next`, in the order to apply them: new content first, removals last. */
export function planFolder(disk: LibraryFolder, next: Library): FolderChange[] {
  const writes: FolderChange[] = [], removes: FolderChange[] = [];
  const taken = new Set(disk.problems.map((problem) => problem.path));
  const paths = new PathTable();
  for (const path of [...Object.keys(disk.texts), ...taken].sort()) paths.reserve(path);
  for (const folder of next.folders ?? []) paths.folder(safeFolder(folder));
  const put = (path: string, text: string) => { writes.push({ op: 'write', path, text, expect: disk.texts[path] ?? null }); };
  const drop = (path: string | undefined) => { if (path && !taken.has(path)) removes.push({ op: 'remove', path, expect: disk.texts[path] ?? '' }); };

  for (const id of Object.keys(next.fits).sort()) {
    const document = next.fits[id]!, held = own(disk.library.fits, id), path = own(disk.fitPaths, id);
    if (!held || !path) { put(paths.fit(document), fitText(document)); continue; }
    if (same('fits', held, document)) continue;
    // The user may have renamed the file: it only moves when the name or the folder of the fit changes.
    const moved = safeFolder(document.folder).toLowerCase() !== safeFolder(held.folder).toLowerCase()
      || safeSegment(document.name).toLowerCase() !== safeSegment(held.name).toLowerCase();
    if (!moved && !taken.has(path)) { if (fitText(document) !== fitText(held)) put(path, fitText(document)); continue; }
    put(paths.fit(document), fitText(document));
    drop(path);
  }
  for (const id of Object.keys(disk.library.fits)) if (!own(next.fits, id)) drop(own(disk.fitPaths, id));

  for (const filed of FILED) {
    const records = record<unknown>(next[filed.map]), held = record<unknown>(disk.library[filed.map]);
    for (const id of Object.keys(records).sort()) {
      const path = own(disk[filed.paths], id);
      if (path && own(held, id) && same(filed.map, held[id], records[id])) continue;
      put(path && !taken.has(path) ? path : filed.path(paths, id), filed.text(records[id]));
    }
    for (const id of Object.keys(held)) if (!own(records, id)) drop(own(disk[filed.paths], id));
  }

  const infos = record<unknown>(next.folder_info), heldInfos = record<unknown>(disk.library.folder_info), wanted = new Map<string, string>();
  for (const id of Object.keys(infos).sort()) {
    const path = own(disk.infoPaths, id) ?? folderFile(paths.folder(safeFolder(id)));
    // Two spellings of one folder: the one on disk, or the first, has the file.
    const holder = Object.keys(infos).sort().find((other) => own(disk.infoPaths, other)?.toLowerCase() === path.toLowerCase()) ?? wanted.get(path.toLowerCase()) ?? id;
    wanted.set(path.toLowerCase(), holder);
    if (holder !== id || taken.has(path) || (own(heldInfos, id) && same('folder_info', heldInfos[id], infos[id]))) continue;
    put(path, folderText(infos[id] as FolderInfo));
  }
  for (const id of Object.keys(heldInfos)) if (!own(infos, id) && !wanted.has(own(disk.infoPaths, id)?.toLowerCase() ?? '')) drop(own(disk.infoPaths, id));

  if (!taken.has(INDEX_PATH)) {
    const held = disk.texts[INDEX_PATH];
    // Up to 1.3 the index repeated the groups. They have their own files now.
    const repeated = held !== undefined && Object.keys(record(parse(held, 'INVALID_LIBRARY_INDEX', INDEX_PATH).groups)).length > 0;
    if (held === undefined || repeated || key(JSON.parse(indexText(disk.library))) !== key(JSON.parse(indexText(next)))) put(INDEX_PATH, indexText(next));
  }
  return [...writes, ...removes];
}

/** File access of the host. Paths are relative to the library folder and use `/`. */
export interface FolderIO {
  /** Every `*.json` file below the folder. Directories starting with a dot may be skipped. */
  list(): Promise<FormatFile[]>;
  /** The current text, or null when there is no such file. */
  read(path: string): Promise<string | null>;
  /** Must replace the file in one step (write beside it, then rename) and create missing directories. */
  write(path: string, text: string): Promise<void>;
  /** Removes the file, and the directories this leaves empty. */
  remove(path: string): Promise<void>;
}
export interface SyncResult { folder: LibraryFolder; conflicts: LibraryConflict[]; written: string[]; removed: string[] }

/** Loads a library folder. */
export async function openFolder(io: Pick<FolderIO, 'list'>): Promise<LibraryFolder> {
  return readFolder(await io.list());
}

/** Files that cannot be read any more count as unchanged since `base`, not as deleted. So does a missing index: its
 *  records are deleted one by one, never by removing the file. */
function keepUnreadable(disk: LibraryFolder, base: LibraryFolder | null): void {
  if (!base) return;
  if (disk.texts[INDEX_PATH] === undefined) {
    for (const [name, value] of Object.entries(base.library)) if (!['format', 'fits', 'groups', 'series', 'folder_info'].includes(name)) disk.library[name] = value;
  }
  for (const { path, code } of disk.problems) {
    if (code === 'DUPLICATE_ID' || path === INDEX_PATH) continue;
    for (const [kind, held, now] of [['fits', base.fitPaths, disk.fitPaths], ['groups', base.groupPaths, disk.groupPaths], ['series', base.seriesPaths, disk.seriesPaths], ['folder_info', base.infoPaths, disk.infoPaths]] as const) {
      const id = Object.keys(held).find((item) => held[item] === path);
      if (id === undefined || own(now, id)) continue;
      (disk.library[kind] as Obj)[id] = base.library[kind]![id];
      now[id] = path;
    }
  }
}

/** Brings the folder and `mine` together: takes over what changed on disk since `base`, then writes what changed in
 *  `mine`. Continue with the returned `folder` as the next base and `folder.library` as the library. */
export async function syncFolder(io: FolderIO, base: LibraryFolder | null, mine: Library, prefer: Prefer = 'disk'): Promise<SyncResult> {
  const own_ = userLibrary(mine);
  const written = new Set<string>(), removed = new Set<string>();
  attempt: for (let n = 0; n < 5; n++) {
    const disk = await openFolder(io);
    const unsupported = disk.problems.find((problem) => problem.path === INDEX_PATH && problem.code === 'UNSUPPORTED_VERSION');
    if (unsupported) throw new FormatError('UNSUPPORTED_VERSION', unsupported.message);
    // An unplugged drive or a cloud folder that is not there yet is not a library whose fits were all deleted.
    if (base && Object.keys(base.texts).length && !Object.keys(disk.texts).length && !disk.problems.length) {
      throw new FormatError('FOLDER_MISSING', 'The library folder is empty or not available');
    }
    keepUnreadable(disk, base);
    const { library, conflicts } = mergeLibraries(base?.library ?? null, disk.library, own_, prefer);
    const texts = { ...disk.texts };
    for (const change of planFolder(disk, library)) {
      // Somebody wrote the file since we read it: start again from what is there now.
      if (!sameText(await io.read(change.path), change.expect)) continue attempt;
      if (change.op === 'write') { await io.write(change.path, change.text); texts[change.path] = change.text; written.add(change.path); }
      else { await io.remove(change.path); delete texts[change.path]; removed.add(change.path); }
    }
    const folder = readFolder(Object.entries(texts).map(([path, text]) => ({ path, text })));
    folder.problems = disk.problems;
    keepUnreadable(folder, { ...disk, library });
    return { folder, conflicts, written: [...written], removed: [...removed] };
  }
  throw new FormatError('FOLDER_BUSY', 'The library folder keeps changing while it is being saved');
}
