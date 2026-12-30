// Sharing fits with other people: docs/sharing.md.
import { defaultFit } from './branches.js';
import { canonicalText, recordDigest } from './digest.js';
import { safeFolder } from './files.js';
import { inFolder, packageFit, packageFolder, packageGroup } from './package.js';
import { folderInfo } from './places.js';
import { PACKAGE_SHAPE, type Shape } from './package-shape.js';
import { FormatError, type FitDocument, type Group, type JsonObject, type Library, type Origin, type Package, type Scenario, type Variant } from './types.js';

type SharedKind = 'characters' | 'damage_patterns' | 'target_profiles' | 'scenarios';
const clone = <T>(value: T): T => structuredClone(value);
const has = (value: object | undefined, key: string) => value !== undefined && Object.hasOwn(value, key);

// ---------------------------------------------------------------- leaving the library

const KEEP = {
  fits: ['format', 'id', 'name', 'notes', 'warning', 'language', 'i18n', 'tags', 'sde', 'main', 'fit', 'refs', 'links', 'alternatives', 'branches', 'active_branch', 'versions', 'variants', 'origin'],
  variants: ['id', 'name', 'notes', 'warning', 'i18n', 'fit', 'alternatives', 'branches', 'active_branch', 'versions'],
  versions: ['id', 'name', 'at', 'notes', 'i18n', 'fit', 'alternatives', 'branches'],
  folder_info: ['format', 'name', 'notes', 'order', 'language', 'i18n'],
  groups: ['format', 'id', 'name', 'notes', 'warning', 'language', 'i18n', 'tags', 'actors', 'relations', 'origin'],
  characters: ['id', 'name', 'default_level', 'levels', 'security_status', 'alpha_clone', 'builtin'],
  damage_patterns: ['id', 'name', 'i18n', 'em', 'thermal', 'kinetic', 'explosive', 'builtin'],
  target_profiles: ['id', 'name', 'i18n', 'em', 'thermal', 'kinetic', 'explosive', 'signature_radius', 'max_velocity', 'radius', 'hp', 'builtin'],
  scenarios: ['id', 'name', 'i18n', 'builtin', 'target', 'params', 'settings'],
  refs: ['character_id', 'damage_pattern_id', 'target_profile_id', 'scenario_ids'],
  links: ['booster_fit_ids', 'projected_fits'],
};
const pick = <T>(record: T, kind: keyof typeof KEEP): T =>
  Object.fromEntries(KEEP[kind].filter((key) => (record as JsonObject)?.[key] !== undefined).map((key) => [key, clone((record as JsonObject)[key])])) as T;
const pickAll = <T>(map: Record<string, T> | undefined, kind: keyof typeof KEEP): Record<string, T> =>
  Object.fromEntries(Object.keys(map ?? {}).sort().map((id) => [id, pick(map![id]!, kind)]));

export interface ShareOptions {
  /** `none` (default): fits refer to all skills at V. `skills`: the user's skill levels go along, without name or game id. */
  characters?: 'none' | 'skills';
}

type Placed = { folder?: string; order?: number };
const folderHasRecords = (library: Library, root: string): boolean =>
  [...Object.values(library.fits), ...Object.values(library.groups ?? {})].some(({ folder }) => inFolder(folder, root));
/** Whether the fit, and the variant if one is named, is there. */
const refersTo = (fits: Record<string, FitDocument>, { fit_id, variant_id }: { fit_id?: unknown; variant_id?: unknown }): boolean =>
  typeof fit_id === 'string' && has(fits, fit_id) && (variant_id == null || Boolean(fits[fit_id]!.variants?.some(({ id }) => id === variant_id)));

/** Brings a package into the form that may leave the computer (docs/sharing.md §2). A `publication` is removed. */
export function cleanPackage(pkg: Package, options: ShareOptions = {}): Package {
  const from = pkg.library;
  const root = { kind: pkg.root.kind, id: pkg.root.id };
  const fits = pickAll(from.fits, 'fits');
  const groups = pickAll(from.groups, 'groups');
  const scenarios = pickAll(from.scenarios, 'scenarios');
  for (const [id, scenario] of Object.entries(scenarios)) {
    const target = scenario.target as JsonObject;
    if (typeof target?.fit_id === 'string' && !refersTo(fits, target)) delete scenarios[id];
  }

  const characters: Library['characters'] = {};
  const characterIds = new Map<string, string>();
  for (const [id, character] of Object.entries(pickAll(from.characters, 'characters'))) {
    if (character.builtin) characters[id] = character;
    else if (options.characters === 'skills') {
      const number = characterIds.size + 1, newId = `character-${number}`;
      characterIds.set(id, newId);
      characters[newId] = { ...character, id: newId, name: `Character ${number}` };
    }
  }

  for (const doc of Object.values(fits)) {
    doc.refs = pick(doc.refs, 'refs');
    doc.links = pick(doc.links, 'links');
    const character = doc.refs.character_id;
    doc.refs.character_id = characterIds.get(character) ?? (has(characters, character) ? character : 'all5');
    doc.refs.scenario_ids = (doc.refs.scenario_ids ?? []).filter((id) => has(scenarios, id));
    doc.links.booster_fit_ids = (doc.links.booster_fit_ids ?? []).filter((id) => has(fits, id));
    doc.links.projected_fits = (doc.links.projected_fits ?? []).filter((link) => refersTo(fits, link));
    doc.history = [];
    if (doc.versions) doc.versions = doc.versions.map((version) => pick(version, 'versions'));
    if (doc.variants) doc.variants = doc.variants.map((variant) => ({ ...pick(variant, 'variants'), history: [], ...(variant.versions ? { versions: variant.versions.map((version) => pick(version, 'versions')) } : {}) }));
  }
  for (const group of Object.values(groups)) {
    const actor = group.actors.find((item) => !refersTo(fits, item));
    if (actor) throw new FormatError('MISSING_RECORD', `The group "${group.name}" uses a fit that does not exist (${actor.fit_id}).`);
  }
  // Where things are is the user's business, unless a place is what they share.
  const infos: Library['folder_info'] = {};
  if (root.kind === 'folder') {
    for (const [own, map] of [[from.fits, fits], [from.groups ?? {}, groups]] as [Record<string, Placed>, Record<string, Placed>][]) {
      for (const [id, record] of Object.entries(map)) {
        const { folder, order } = own[id]!;
        if (inFolder(folder, root.id)) Object.assign(record, { folder: safeFolder(folder), ...(typeof order === 'number' ? { order } : {}) });
      }
    }
    for (const folder of Object.keys(from.folder_info ?? {}).sort()) if (inFolder(folder, root.id) && !Object.keys(infos).some((item) => item.toLowerCase() === safeFolder(folder).toLowerCase())) infos[safeFolder(folder)] = pick(from.folder_info![folder]!, 'folder_info');
  }
  return {
    format: 'exfa/package@1',
    root,
    library: {
      format: 'exfa/library@1', folders: [], fits, characters,
      damage_patterns: pickAll(from.damage_patterns, 'damage_patterns'),
      target_profiles: pickAll(from.target_profiles, 'target_profiles'),
      scenarios, fleets: {}, groups, ...(Object.keys(infos).length ? { folder_info: infos } : {}),
    },
  };
}

/** A fit, a group or everything in a collection or set, with all it needs, ready to be sent to somebody else. */
export function sharePackage(library: Library, root: Package['root'], options: ShareOptions = {}): Package {
  if (root.kind === 'folder') {
    const pkg = packageFolder(library, root.id);
    if (!folderHasRecords(pkg.library, root.id)) throw new FormatError('MISSING_RECORD', `There is nothing in "${root.id}".`);
    return cleanPackage(pkg, options);
  }
  const map = root.kind === 'fit' ? library.fits : library.groups;
  if (!has(map, root.id)) throw new FormatError('MISSING_RECORD', `There is no ${root.kind} with the id "${root.id}".`);
  return cleanPackage(root.kind === 'fit' ? packageFit(library, library.fits[root.id]!) : packageGroup(library, library.groups[root.id]!), options);
}

// ---------------------------------------------------------------- packages from strangers

export type PackageProblemCode =
  | 'NOT_JSON' | 'NOT_A_PACKAGE' | 'UNSUPPORTED_VERSION' | 'TOO_LARGE' | 'TOO_DEEP' | 'TOO_MANY' | 'TOO_LONG'
  | 'MISSING' | 'WRONG_TYPE' | 'BAD_ID' | 'ID_MISMATCH' | 'MISSING_RECORD' | 'BAD_URL';
export interface PackageProblem { code: PackageProblemCode; path: string }

export const MAX_PACKAGE_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 32, MAX_PROBLEMS = 50;
const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
// eslint-disable-next-line no-control-regex
const goodId = (id: string) => id !== '' && [...id].length <= 128 && !/[\u0000-\u001f\u007f]/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id);
const goodUrl = (url: string) => /^https:\/\/[^\s/?#@\\]+([/?#][^\s\\]*)?$/i.test(url);

function deeperThan(value: unknown, limit: number): boolean {
  const open: [unknown, number][] = [[value, 1]];
  for (let entry = open.pop(); entry; entry = open.pop()) {
    const [item, depth] = entry;
    if (!item || typeof item !== 'object') continue;
    if (depth > limit) return true;
    for (const child of Object.values(item)) open.push([child, depth + 1]);
  }
  return false;
}

/** What keeps a package from being used (docs/sharing.md §7); an empty list means it is fine. */
export function checkPackage(value: unknown): PackageProblem[] {
  if (!isObject(value) || typeof value.format !== 'string' || !value.format.startsWith('exfa/package@')) return [{ code: 'NOT_A_PACKAGE', path: '' }];
  if (value.format !== 'exfa/package@1') return [{ code: 'UNSUPPORTED_VERSION', path: 'format' }];
  if (deeperThan(value, MAX_DEPTH)) return [{ code: 'TOO_DEEP', path: '' }];
  const problems: PackageProblem[] = [];
  const report = (code: PackageProblemCode, path: string) => { if (problems.length < MAX_PROBLEMS) problems.push({ code, path }); };

  const check = (shape: Shape, item: unknown, path: string): void => {
    if (shape === 'any') return;
    if (shape === 'object') { if (!isObject(item)) report('WRONG_TYPE', path); return; }
    if (shape === 'bool') { if (typeof item !== 'boolean') report('WRONG_TYPE', path); return; }
    if (shape === 'num') { if (typeof item !== 'number' || !Number.isFinite(item)) report('WRONG_TYPE', path); return; }
    if (shape === 'int') { if (!Number.isSafeInteger(item) || (item as number) < 0) report('WRONG_TYPE', path); return; }
    if (typeof item === 'string' && /\p{Surrogate}/u.test(item)) return report('WRONG_TYPE', path);
    if (shape === 'id') { if (typeof item !== 'string') report('WRONG_TYPE', path); else if (!goodId(item)) report('BAD_ID', path); return; }
    if ('text' in shape) { if (typeof item !== 'string') report('WRONG_TYPE', path); else if ([...item].length > shape.text) report('TOO_LONG', path); return; }
    if ('level' in shape) { if (!Number.isInteger(item) || (item as number) < 0 || (item as number) > shape.level) report('WRONG_TYPE', path); return; }
    if ('enum' in shape) { if (typeof item !== 'string' || !shape.enum.includes(item)) report('WRONG_TYPE', path); return; }
    if ('list' in shape) {
      if (!Array.isArray(item)) return report('WRONG_TYPE', path);
      if (item.length > shape.list[1]) return report('TOO_MANY', path);
      item.forEach((entry, index) => check(shape.list[0], entry, `${path}[${index}]`));
      return;
    }
    if (!isObject(item)) return report('WRONG_TYPE', path);
    const inside = (key: string) => (path ? `${path}.${key}` : key);
    if ('fields' in shape) {
      for (const [field, inner] of Object.entries(shape.fields)) {
        const key = field.replace(/\?$/, ''), member = has(item, key) ? item[key] : undefined;
        if (member === undefined || member === null) { if (key === field) report('MISSING', inside(key)); } else check(inner, member, inside(key));
      }
      return;
    }
    const [inner, most] = 'map' in shape ? shape.map : shape.records;
    const keys = Object.keys(item).sort();
    if (keys.length > most) return report('TOO_MANY', path);
    for (const key of keys) {
      if (!goodId(key)) { report('BAD_ID', path); continue; }
      check(inner, item[key], inside(key));
      if ('records' in shape && isObject(item[key]) && typeof item[key].id === 'string' && item[key].id !== key) report('ID_MISMATCH', inside(key));
    }
  };
  check(PACKAGE_SHAPE, value, '');
  if (problems.length) return problems;

  const { root, library, publication } = value as unknown as Package;
  /** `at`: where the reference is, or the path of a plain id. */
  const fit = (item: unknown, at: string) => {
    if (typeof item === 'string') { if (!has(library.fits, item)) report('MISSING_RECORD', at); return; }
    const ref = item as { fit_id?: unknown };
    if (typeof ref.fit_id !== 'string') return;
    if (!has(library.fits, ref.fit_id)) report('MISSING_RECORD', `${at}.fit_id`); else if (!refersTo(library.fits, ref)) report('MISSING_RECORD', `${at}.variant_id`);
  };
  if (root.kind === 'folder' ? !folderHasRecords(library, root.id) : !has(root.kind === 'fit' ? library.fits : library.groups ?? {}, root.id)) report('MISSING_RECORD', 'root.id');
  const url = (item: unknown, path: string) => { if (typeof item === 'string' && !goodUrl(item)) report('BAD_URL', path); };
  const urls = (item: Partial<Origin> | undefined | null, path: string) => { url(item?.url, `${path}.url`); url(item?.package_url, `${path}.package_url`); };
  for (const id of Object.keys(library.fits).sort()) {
    const { refs, links, origin } = library.fits[id]!, path = `library.fits.${id}`;
    refs.scenario_ids?.forEach((item, index) => { if (!has(library.scenarios ?? {}, item)) report('MISSING_RECORD', `${path}.refs.scenario_ids[${index}]`); });
    links.booster_fit_ids?.forEach((item, index) => fit(item, `${path}.links.booster_fit_ids[${index}]`));
    links.projected_fits?.forEach((item, index) => fit(item, `${path}.links.projected_fits[${index}]`));
    urls(origin, `${path}.origin`);
  }
  for (const id of Object.keys(library.groups ?? {}).sort()) {
    const { actors, origin } = library.groups[id]!, path = `library.groups.${id}`;
    actors.forEach((item, index) => fit(item, `${path}.actors[${index}]`));
    urls(origin, `${path}.origin`);
  }
  for (const id of Object.keys(library.scenarios ?? {}).sort()) {
    const target = library.scenarios[id]!.target as JsonObject, path = `library.scenarios.${id}.target`;
    if (target.profile_id == null && target.fit_id == null && target.profile == null) report('MISSING', path);
    fit(target, path);
  }
  if (publication) {
    if (publication.revision < 1) report('WRONG_TYPE', 'publication.revision');
    urls(publication, 'publication');
  }
  return problems;
}

/** Reads and checks the text of a package file. Throws a `FormatError` with the first problem. */
export function parsePackage(text: string): Package {
  const refuse = ({ code, path }: PackageProblem): never => { throw new FormatError(code, path ? `${code}: ${path}` : code); };
  if (new TextEncoder().encode(text).length > MAX_PACKAGE_BYTES) refuse({ code: 'TOO_LARGE', path: '' });
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\ufeff/, '')); } catch { refuse({ code: 'NOT_JSON', path: '' }); }
  const problem = checkPackage(value)[0];
  if (problem) refuse(problem);
  return value as Package;
}

// ---------------------------------------------------------------- entering a library

export interface InstallOptions { now?: Date; newId?: () => string }
export interface InstalledRecord { kind: 'fit' | 'group'; id: string }
export interface InstallResult {
  root: { kind: Package['root']['kind']; id: string };
  added: InstalledRecord[];
  updated: InstalledRecord[];
  unchanged: InstalledRecord[];
  /** Installed before and changed by the user since: left alone, the new version is among `added`. */
  kept: InstalledRecord[];
}

const MAX_HISTORY = 50;
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
/** Scheme, host and port of a site; publication ids are unique per site. */
const siteOf = (url: unknown) => (typeof url === 'string' ? /^https:\/\/[^/?#]+/i.exec(url)?.[0].toLowerCase().replace(/:443$/, '') ?? '' : '');
const defaultOf = ({ fit, alternatives }: FitDocument | Variant) => defaultFit({ fit, alternatives: alternatives ?? [] });
const contentOf = (record: JsonObject) => { const { id: _id, builtin: _builtin, ...rest } = record; return canonicalText(rest); };

/** Records of a publication that the user changed, and those that use one of them: a fleet with a changed ship is a changed fleet. */
function touchedRecords(library: Library, publication: string, site: string): Set<FitDocument | Group> {
  const records = [...Object.values(library.fits), ...Object.values(library.groups)]
    .filter(({ origin }) => origin?.publication === publication && siteOf(origin.url) === site);
  const uses = (record: FitDocument | Group): (string | undefined)[] => {
    if (record.format === 'exfa/group@1') return (record as Group).actors.map((actor) => actor.fit_id);
    const { refs, links } = record as FitDocument;
    return [
      ...(links.booster_fit_ids ?? []), ...(links.projected_fits ?? []).map((link) => link.fit_id),
      ...(refs.scenario_ids ?? []).map((id) => (library.scenarios[id]?.target as JsonObject | undefined)?.fit_id as string | undefined),
    ];
  };
  const touched = new Set(records.filter((record) => recordDigest(record) !== record.origin!.digest));
  for (let size = -1; size !== touched.size;) {
    size = touched.size;
    for (const record of records) if (uses(record).some((id) => id !== undefined && has(library.fits, id) && touched.has(library.fits[id]!))) touched.add(record);
  }
  return touched;
}

/** Adds a package to a library without touching anything the user made (docs/sharing.md §6). Changes `library`. */
export function installPackage(library: Library, pkg: Package, options: InstallOptions = {}): InstallResult {
  const problem = checkPackage(pkg)[0];
  if (problem) throw new FormatError(problem.code, problem.path ? `${problem.code}: ${problem.path}` : problem.code);
  const now = (options.now ?? new Date()).toISOString(), newId = options.newId ?? uid;
  const { publication } = pkg, source = pkg.library;
  const maps = { fits: library.fits as Record<string, FitDocument | Group>, groups: library.groups as Record<string, FitDocument | Group> };
  const unused = (map: object) => { let id = newId(); while (has(map, id)) id = newId(); return id; };

  // Where every fit and group of the package goes.
  type Plan = { map: 'fits' | 'groups'; from: string; id: string; mine: FitDocument | Group | undefined };
  const plans: Plan[] = [], kept: InstalledRecord[] = [];
  const touched = publication ? touchedRecords(library, publication.id, siteOf(publication.url)) : new Set<FitDocument | Group>();
  const kindOf = (map: Plan['map']) => (map === 'fits' ? 'fit' : 'group');
  for (const map of ['fits', 'groups'] as const) {
    for (const from of Object.keys(source[map] ?? {}).sort()) {
      if (!publication) {
        const mine = has(maps[map], from) ? maps[map][from] : undefined;
        plans.push({ map, from, id: from, mine });
        continue;
      }
      const installed = Object.keys(maps[map]).sort().map((id) => maps[map][id]!).filter(({ origin }) =>
        origin?.publication === publication.id && origin.record === from && siteOf(origin.url) === siteOf(publication.url));
      const mine = installed.filter((record) => !touched.has(record))
        .reduce<FitDocument | Group | undefined>((best, record) => (best && best.origin!.revision >= record.origin!.revision ? best : record), undefined);
      if (!mine) kept.push(...installed.map(({ id }) => ({ kind: kindOf(map), id }) as InstalledRecord));
      plans.push({ map, from, id: mine?.id ?? unused(maps[map]), mine });
    }
  }
  const place = (map: Plan['map'], from: string) => plans.find((plan) => plan.map === map && plan.from === from)?.id ?? from;

  // Shared records: the local one if it is the same, else a new one.
  const fresh = new Map<string, string>();
  const shared = (kind: SharedKind, id: string, add: boolean): string => {
    const locals = library[kind] as Record<string, JsonObject>, incoming = source[kind]?.[id] as JsonObject | undefined;
    if (has(locals, id) && locals[id]!.builtin) return id;
    if (!incoming || !has(source[kind], id)) return id;
    const record = clone(incoming);
    delete record.builtin;
    if (kind === 'scenarios') {
      const target = record.target as JsonObject;
      if (typeof target.profile_id === 'string') target.profile_id = shared('target_profiles', target.profile_id, add);
      if (typeof target.fit_id === 'string') target.fit_id = place('fits', target.fit_id);
    }
    const content = contentOf(record);
    const same = Object.keys(locals).sort().find((key) => contentOf(locals[key]!) === content);
    if (same !== undefined) return same;
    const key = `${kind} ${id}`;
    if (!fresh.has(key)) fresh.set(key, unused(locals));
    record.id = fresh.get(key)!;
    if (add) locals[record.id as string] = record;
    return record.id as string;
  };
  const moved = ({ map, from, id, mine }: Plan, add: boolean): FitDocument | Group => {
    const record = clone(source[map][from]!);
    record.id = id;
    if (map === 'groups') { for (const actor of (record as Group).actors) actor.fit_id = place('fits', actor.fit_id); return record; }
    const doc = record as FitDocument;
    delete doc.relations;
    // The character of an installed fit is the user's choice.
    doc.refs.character_id = (mine as FitDocument | undefined)?.refs.character_id ?? shared('characters', doc.refs.character_id, add);
    doc.refs.damage_pattern_id = shared('damage_patterns', doc.refs.damage_pattern_id, add);
    doc.refs.target_profile_id = shared('target_profiles', doc.refs.target_profile_id, add);
    doc.refs.scenario_ids = (doc.refs.scenario_ids ?? []).map((item) => shared('scenarios', item, add));
    doc.links.booster_fit_ids = (doc.links.booster_fit_ids ?? []).map((item) => place('fits', item));
    doc.links.projected_fits = (doc.links.projected_fits ?? []).map((link) => ({ ...link, fit_id: place('fits', link.fit_id) }));
    return doc;
  };

  // A file without publication: only records with the same id and content count as already there. Giving one a new id
  // changes what refers to it, so this repeats until nothing changes.
  if (!publication) {
    for (let again = true; again;) {
      again = false;
      for (const plan of plans) {
        if (!plan.mine || recordDigest(moved(plan, false)) === recordDigest(plan.mine)) continue;
        plan.mine = undefined;
        plan.id = unused(maps[plan.map]);
        again = true;
      }
    }
  }

  const folderRoot = pkg.root.kind === 'folder';
  const result: InstallResult = { root: { kind: pkg.root.kind, id: folderRoot ? safeFolder(pkg.root.id) : place(pkg.root.kind === 'fit' ? 'fits' : 'groups', pkg.root.id) }, added: [], updated: [], unchanged: [], kept };
  for (const plan of plans) {
    const { map, from, id, mine } = plan, entry: InstalledRecord = { kind: kindOf(map), id };
    const origin = (record: FitDocument | Group): Origin => ({
      publication: publication!.id, revision: publication!.revision, record: from,
      ...(publication!.url ? { url: publication!.url } : {}), ...(publication!.package_url ? { package_url: publication!.package_url } : {}),
      digest: recordDigest(record),
    });
    if (mine && recordDigest(moved(plan, false)) === recordDigest(mine)) {
      if (publication) mine.origin = origin(mine);
      result.unchanged.push(entry);
      continue;
    }
    const record = moved(plan, true), folder = folderRoot ? safeFolder(record.folder) : '';
    if (folder) record.folder = folder; else { delete record.folder; delete record.order; }
    if (map === 'fits') { const doc = record as FitDocument; doc.history = []; for (const variant of doc.variants ?? []) variant.history = []; delete doc.ui; }
    record.created = now;
    record.modified = now;
    if (mine) {
      for (const key of ['folder', 'order', 'created', 'ui']) { if (mine[key] === undefined) delete record[key]; else record[key] = mine[key]; }
      const tags = [...new Set([...(mine.tags ?? []), ...(record.tags ?? [])])];
      if (tags.length) record.tags = tags;
      if (map === 'fits') {
        const old = mine as FitDocument, doc = record as FitDocument;
        const carry = (from: FitDocument | Variant, to: FitDocument | Variant) => {
          to.history = from.history ?? [];
          if (canonicalText(defaultOf(from)) !== canonicalText(defaultOf(to))) to.history = [...to.history, { at: now, fit: from.fit }].slice(-MAX_HISTORY);
        };
        carry(old, doc);
        for (const variant of doc.variants ?? []) { const held = old.variants?.find(({ id }) => id === variant.id); if (held) carry(held, variant); }
        if (old.relations) doc.relations = old.relations;
      }
    }
    if (publication) record.origin = origin(record);
    maps[map][id] = record;
    (mine ? result.updated : result.added).push(entry);
  }
  if (folderRoot) {
    for (const [folder, info] of Object.entries(source.folder_info ?? {})) if (inFolder(folder, pkg.root.id) && !folderInfo(library, folder)) (library.folder_info ??= {})[safeFolder(folder)] = clone(info);
  }
  return result;
}
