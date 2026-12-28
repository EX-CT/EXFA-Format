import { FormatError, type FitDocument, type FolderInfo, type Group, type Library, type Series } from './types.js';
import { readFolder } from './folder.js';

export interface FormatFile { path: string; text: string }

export const INDEX_PATH = 'library.exfa.json';
export const GROUP_DIR = 'groups';
export const SERIES_DIR = 'series';
/** In the directory it describes. */
export const FOLDER_FILE = '_folder.json';
const DOC_ORDER = ['format', 'id', 'name', 'notes', 'warning', 'i18n', 'tags', 'created', 'modified', 'sde', 'main', 'fit', 'refs', 'links', 'alternatives', 'branches', 'active_branch', 'versions', 'variants', 'relations', 'history', 'ui'];
const TEXTS = ['name', 'notes', 'warning', 'note', 'i18n'];
const FIELD_ORDER: Record<string, string[]> = {
  libraryIndex: ['format', 'folders', 'characters', 'damage_patterns', 'target_profiles', 'scenarios', 'fleets', 'groups'],
  fitDocument: DOC_ORDER,
  fit: ['ship', 'modules', 'drones', 'fighters', 'implants', 'boosters', 'cargo', 'projected', 'fleet_buffs', 'environment', 'overrides', 'options'],
  ship: ['type_id', 'mode_type_id'],
  mutation: ['base_type_id', 'mutaplasmid_type_id', 'attributes'],
  refs: ['character_id', 'damage_pattern_id', 'target_profile_id', 'scenario_ids'],
  links: ['booster_fit_ids', 'projected_fits'],
  projected_fits: ['fit_id', 'variant_id', 'amount', 'distance_m'],
  alternatives: ['id', 'list', 'name', 'note', 'i18n', 'options'],
  alternativeOptions: ['type_id', 'charge_type_id', 'quantity', 'state', 'mutation', 'side_effects', 'reason', 'note', 'i18n'],
  branches: ['id', 'name', 'note', 'picks'],
  history: ['at', 'by', 'fit', 'note'],
  main: TEXTS,
  versions: ['id', 'name', 'at', 'by', 'notes', 'i18n', 'fit', 'alternatives', 'branches'],
  variants: ['id', 'name', 'notes', 'warning', 'i18n', 'created', 'modified', 'fit', 'alternatives', 'branches', 'active_branch', 'versions', 'history'],
  folder: ['format', 'name', 'notes', 'order', 'i18n', 'created', 'modified'],
  fitOptions: ['factor_reload', 'spool', 'rah'],
  character: ['id', 'name', 'default_level', 'levels', 'security_status', 'alpha_clone', 'builtin', 'esi'],
  damagePattern: ['id', 'name', 'em', 'thermal', 'kinetic', 'explosive', 'builtin'],
  targetProfile: ['id', 'name', 'em', 'thermal', 'kinetic', 'explosive', 'signature_radius', 'max_velocity', 'radius', 'hp', 'builtin'],
  scenario: ['id', 'name', 'builtin', 'target', 'params', 'settings'],
  fleet: ['id', 'name', 'folder', 'notes', 'members'],
  group: ['format', 'id', 'name', 'folder', 'notes', 'actors', 'relations'],
  series: ['format', 'id', 'name', 'notes', 'tags', 'created', 'modified', 'members', 'relations'],
  seriesMembers: ['fit_id', 'from', 'note'],
  seriesRelations: ['id', 'kind', 'target', 'note'],
  target: ['kind', 'id', 'variant_id'],
  actors: ['id', 'fit_id', 'variant_id', 'label', 'role'],
  relations: ['id', 'kind', 'source', 'targets', 'source_item_ids', 'amount', 'distance_m', 'enabled', 'notes'],
  modules: ['id', 'type_id', 'slot', 'state', 'charge_type_id', 'mutation', 'spool', 'group', 'alt_id'],
  drones: ['id', 'type_id', 'quantity', 'active', 'mutation', 'alt_id'],
  fighters: ['id', 'type_id', 'quantity', 'active', 'abilities'],
  boosters: ['type_id', 'side_effects'],
  cargo: ['id', 'type_id', 'quantity', 'alt_id'],
  projected: ['kind', 'type_id', 'state', 'charge_type_id', 'quantity', 'amount', 'distance_m'],
  fleet_buffs: ['buff_id', 'value'],
  environment: ['effect_type_ids', 'system_security'],
  overrides: ['type_id', 'attribute_id', 'value'],
  params: ['distance_m', 'time_s', 'tgt_speed_mps', 'tgt_speed_pct', 'tgt_sig_m', 'atk_speed_mps', 'atk_speed_pct', 'atk_angle_deg', 'tgt_angle_deg'],
  settings: ['ignore_resists', 'apply_projected', 'ignore_lock_range', 'ignore_drone_control_range', 'mobile_drone_mode'],
  members: ['fit_id', 'role'],
};

function stable(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => stable(item, key));
  if (!value || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  const preferred = FIELD_ORDER[key] ?? [];
  const known = preferred.filter((item) => Object.hasOwn(source, item));
  const rest = Object.keys(source).filter((item) => !preferred.includes(item)).sort();
  const childKey = (item: string) => {
    if (key === 'libraryIndex' && ['characters', 'damage_patterns', 'target_profiles', 'scenarios', 'fleets', 'groups'].includes(item)) return item;
    if (key === 'series' && (item === 'members' || item === 'relations')) return item === 'members' ? 'seriesMembers' : 'seriesRelations';
    if (key === 'fitDocument' && item === 'relations') return 'seriesRelations';
    if (key === 'fit' && item === 'options') return 'fitOptions';
    if (key === 'alternatives' && item === 'options') return 'alternativeOptions';
    return item;
  };
  return Object.fromEntries([...known, ...rest].map((item) => {
    const valueKey = key === 'libraryIndex' && ['characters', 'damage_patterns', 'target_profiles', 'scenarios', 'fleets', 'groups'].includes(item)
      ? 'mapValues'
      : item;
    if (valueKey === 'mapValues' && source[item] && typeof source[item] === 'object' && !Array.isArray(source[item])) {
      const entries = Object.entries(source[item] as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
      const mapValueKey = item === 'damage_patterns' ? 'damagePattern'
        : item === 'target_profiles' ? 'targetProfile' : item === 'scenarios' ? 'scenario'
          : item === 'fleets' ? 'fleet' : item === 'groups' ? 'group' : 'character';
      const mapping = Object.fromEntries(entries.map(([id, entry]) => [id, stable(entry, mapValueKey)]));
      return [item, mapping];
    }
    const nextKey = childKey(item);
    return [item, stable(source[item], nextKey)];
  }));
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
const utf8 = new TextEncoder();

/** One path segment that Windows, macOS and Linux all accept: at most 80 characters and 120 UTF-8 bytes, no reserved
 *  device name, no leading dot (hidden) and no trailing dot (dropped by Windows). */
export function safeSegment(value: string, empty = 'fit'): string {
  let result = '', bytes = 0, count = 0;
  for (const character of value.replace(/[\\/:\*?"<>|\u0000-\u001f\u007f-\u009f]/g, '_').trim()) {
    bytes += utf8.encode(character).length;
    if (++count > 80 || bytes > 120) break;
    result += character;
  }
  result = result.trim().replace(/^\.+|\.+$/g, (dots) => '_'.repeat(dots.length));
  if (!result) return empty;
  return RESERVED.test(result) ? `_${result}` : result;
}

export function safeFolder(folder: string | undefined): string {
  return (folder ?? '').split('/').map((part) => part.trim()).filter(Boolean).map((part) => safeSegment(part, '_')).join('/');
}

function safeId(id: string): string {
  return encodeURIComponent(id).replace(/\*/g, '%2A');
}

function json(value: unknown, key: string): string {
  return `${JSON.stringify(stable(value, key), null, 2)}\n`;
}

const SHARED = ['characters', 'damage_patterns', 'target_profiles', 'scenarios', 'fleets'] as const;

/** Text of `library.exfa.json`: everything that has no file of its own. */
export function indexText(library: Library): string {
  const known = ['format', 'folders', 'fits', 'groups', 'series', 'folder_info', ...SHARED] as string[];
  return json({
    format: 'exfa/library-index@1',
    folders: [...new Set((library.folders ?? []).map((folder) => safeFolder(folder)).filter(Boolean))],
    ...Object.fromEntries(SHARED.map((key) => [key, library[key] ?? {}])),
    ...Object.fromEntries(Object.entries(library).filter(([key]) => !known.includes(key)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  }, 'libraryIndex');
}

/** Text of a fit file. The folder is the directory, so it is not repeated in the file. */
export function fitText(document: FitDocument): string {
  const { folder: _folder, ...onDisk } = document;
  return json(onDisk, 'fitDocument');
}

export const groupText = (group: Group): string => json(group, 'group');
export const seriesText = (series: Series): string => json(series, 'series');
export const folderText = (info: FolderInfo): string => json(info, 'folder');
export const folderFile = (folder: string): string => (folder ? `${folder}/${FOLDER_FILE}` : FOLDER_FILE);

/** Hands out paths that do not collide on file systems that ignore case. */
export class PathTable {
  private readonly used = new Set<string>();
  private readonly spelling = new Map<string, string>();

  /** Marks an existing file (and the spelling of its directories) as taken. */
  reserve(path: string): void {
    this.used.add(path.toLowerCase());
    this.folder(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
  }

  /** The folder with the spelling first seen for each level (`pvp` and `PvP` are one directory on Windows). */
  folder(path: string): string {
    let result = '';
    for (const part of path.split('/').filter(Boolean)) {
      const next = result ? `${result}/${part}` : part;
      const key = next.toLowerCase();
      if (!this.spelling.has(key)) this.spelling.set(key, next);
      result = this.spelling.get(key)!;
    }
    return result;
  }

  private take(stem: string, extension: string): string {
    for (let n = 1; ; n++) {
      const path = `${stem}${n > 1 ? `~${n}` : ''}${extension}`;
      if (this.used.has(path.toLowerCase())) continue;
      this.used.add(path.toLowerCase());
      return path;
    }
  }

  fit(document: FitDocument): string {
    const folder = this.folder(safeFolder(document.folder));
    return this.take(`${folder ? `${folder}/` : ''}${safeSegment(document.name)}.${safeId(document.id)}`, '.exfa.json');
  }

  group(id: string): string {
    return this.take(`${GROUP_DIR}/${safeId(id)}`, '.json');
  }

  series(id: string): string {
    return this.take(`${SERIES_DIR}/${safeId(id)}`, '.json');
  }
}

/** A whole library as a new set of files (zip export, first export into an empty folder). To write into a folder that
 *  already holds a library use `syncFolder`. */
export function toFiles(library: Library): FormatFile[] {
  const paths = new PathTable();
  for (const folder of library.folders ?? []) paths.folder(safeFolder(folder));
  const files: FormatFile[] = [{ path: INDEX_PATH, text: indexText(library) }], described = new Set<string>();
  for (const folder of Object.keys(library.folder_info ?? {}).sort()) {
    const path = folderFile(paths.folder(safeFolder(folder)));
    if (!described.has(path)) files.push({ path, text: folderText(library.folder_info![folder]!) });
    described.add(path);
  }
  const sortKey = (document: FitDocument) => `${safeFolder(document.folder)}/${safeSegment(document.name)}.${safeId(document.id)}.exfa.json`;
  for (const document of Object.values(library.fits).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))) {
    files.push({ path: paths.fit(document), text: fitText(document) });
  }
  for (const group of Object.values(library.groups ?? {}).sort((a, b) => a.id.localeCompare(b.id))) {
    files.push({ path: paths.group(group.id), text: groupText(group) });
  }
  for (const series of Object.values(library.series ?? {}).sort((a, b) => a.id.localeCompare(b.id))) {
    files.push({ path: paths.series(series.id), text: seriesText(series) });
  }
  return files;
}

export function cleanPath(path: string): string {
  const normalized = path.replaceAll('\\', '/').replace(/^(\.\/+)+/, '');
  if (normalized.startsWith('/') || /^[a-z]:/i.test(normalized) || normalized.split('/').some((part) => part === '..')) {
    throw new FormatError('UNSAFE_PATH', `Unsafe format path: ${path}`);
  }
  return normalized;
}

/** Strict reader: throws on the first file that cannot be read. `readFolder` reports such files instead. */
export function fromFiles(files: FormatFile[]): Library {
  const folder = readFolder(files);
  const problem = folder.problems.find((item) => item.code !== 'DUPLICATE_ID');
  if (problem) throw new FormatError(problem.code, problem.message);
  return folder.library;
}
