// Collections and sets: where the fits of a library are (docs/levels.md §1).
import { safeFolder, safeSegment } from './files.js';
import { FormatError, type FolderInfo, type Library } from './types.js';

export interface Place {
  /** `Incursion/TLA`: the `folder` of the fits in it. */
  folder: string;
  name: string;
  info?: FolderInfo;
  /** Ids of what is directly in it, by `order`, then by name. */
  fits: string[];
  groups: string[];
}
export interface Collection extends Place { sets: Place[] }
/** `fits` and `groups` are the unsorted ones. */
export interface LibraryPlaces { fits: string[]; groups: string[]; collections: Collection[] }

const compare = <T extends string | number>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
const inside = (folder: string, parent: string) => folder.toLowerCase() === parent.toLowerCase() || folder.toLowerCase().startsWith(`${parent.toLowerCase()}/`);
const depth = (folder: string) => (folder ? folder.split('/').length : 0);

/** The description of a folder; upper and lower case are the same folder. */
export function folderInfo(library: Library, folder: string): FolderInfo | undefined {
  const key = Object.keys(library.folder_info ?? {}).sort().find((item) => safeFolder(item).toLowerCase() === safeFolder(folder).toLowerCase());
  return key === undefined ? undefined : library.folder_info![key];
}

/** The collections of a library with their sets, in the order to show them. */
export function listCollections(library: Library): LibraryPlaces {
  const result: LibraryPlaces = { fits: [], groups: [], collections: [] }, places = new Map<string, Place>();
  const at = (value: string | undefined): Pick<Place, 'fits' | 'groups'> => {
    const folder = safeFolder(value);
    if (!folder) return result;
    const held = places.get(folder.toLowerCase());
    if (held) return held;
    const [first, ...rest] = folder.split('/') as [string, ...string[]], info = folderInfo(library, folder);
    // The name in the description counts only while the directory still fits it.
    const own = info?.name && safeSegment(info.name, '_').toLowerCase() === folder.split('/').at(-1)!.toLowerCase() ? info.name : undefined;
    const place: Place = { folder, name: rest.length ? [...rest.slice(0, -1), own ?? rest.at(-1)].join(' / ') : own ?? first, ...(info ? { info } : {}), fits: [], groups: [] };
    places.set(folder.toLowerCase(), place);
    if (rest.length) { at(first); (places.get(first.toLowerCase()) as Collection).sets.push(place); } else result.collections.push(Object.assign(place, { sets: [] }));
    return place;
  };
  for (const folder of [...(library.folders ?? []), ...Object.keys(library.folder_info ?? {}).sort()]) at(folder);
  const rank = (a: { order?: number } | undefined, b: { order?: number } | undefined) => compare(a?.order ?? Infinity, b?.order ?? Infinity);
  const sorted = <T extends { id: string; name: string; order?: number }>(records: Record<string, T> | undefined) =>
    Object.values(records ?? {}).sort((a, b) => rank(a, b) || compare(a.name.toLowerCase(), b.name.toLowerCase()) || compare(a.id, b.id));
  for (const doc of sorted(library.fits)) at(doc.folder).fits.push(doc.id);
  for (const group of sorted(library.groups)) at(group.folder).groups.push(group.id);
  const order = (a: Place, b: Place) => rank(a.info, b.info) || compare(a.name.toLowerCase(), b.name.toLowerCase()) || compare(a.folder, b.folder);
  result.collections.sort(order);
  for (const collection of result.collections) collection.sets.sort(order);
  return result;
}

/** Renames or moves a collection or set with everything in it. `to` may exist already; its description stays. Moving a
 *  place into the one above it, or a collection to `''`, dissolves it and drops its description. Changes `library`. */
export function moveFolder(library: Library, from: string, to: string): void {
  const source = safeFolder(from), target = safeFolder(to);
  if (!source || source === target) return;
  const moved = (folder: string) => [target, ...folder.split('/').slice(depth(source))].filter(Boolean).join('/');
  const records = [library.fits, library.groups ?? {}, library.fleets ?? {}].flatMap((map) => Object.values(map) as { folder?: string }[])
    .filter(({ folder }) => folder && inside(safeFolder(folder), source));
  const infos = Object.keys(library.folder_info ?? {}).sort().filter((key) => inside(safeFolder(key), source));
  const folders = (library.folders ?? []).map((folder) => safeFolder(folder));
  for (const folder of [...records.map((record) => safeFolder(record.folder)), ...infos.map((key) => safeFolder(key)), ...folders.filter((folder) => inside(folder, source))]) {
    if (depth(moved(folder)) > Math.max(2, depth(folder))) throw new FormatError('FOLDER_TOO_DEEP', `A set cannot hold another one: ${moved(folder)}`);
  }
  for (const record of records) { const folder = moved(safeFolder(record.folder)); if (folder) record.folder = folder; else delete record.folder; }
  library.folders = [...new Set(folders.map((folder) => (inside(folder, source) ? moved(folder) : folder)).filter(Boolean))];
  for (const key of infos) {
    const folder = moved(safeFolder(key)), info = library.folder_info![key]!;
    delete library.folder_info![key];
    const dissolved = safeFolder(key).toLowerCase() === source.toLowerCase() && (!target || inside(source, target)) && source.toLowerCase() !== target.toLowerCase();
    if (!dissolved && !folderInfo(library, folder)) library.folder_info![folder] = info;
  }
}
