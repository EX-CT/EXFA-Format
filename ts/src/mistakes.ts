// What an author probably did not mean (docs/levels.md §8). rust/src/mistakes.rs finds the same.
import { BUILTINS } from './builtins.js';
import type { Alternative, Branch, Fit, FitDocument, JsonObject, Library, Version } from './types.js';

export type MistakeCode =
  | 'NO_NAME' | 'NO_ITEM' | 'BAD_QUANTITY' | 'DUPLICATE_ID' | 'UNKNOWN_ALTERNATIVE' | 'TOO_FEW_OPTIONS' | 'BAD_PICK' | 'UNKNOWN_BRANCH'
  | 'MISSING_RECORD' | 'BAD_LANGUAGE';
export interface Mistake { code: MistakeCode; path: string }

const has = (map: object | undefined, key: string) => map !== undefined && Object.hasOwn(map, key);
const isObject = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
/** Country codes that are easily taken for languages: `cn` is `zh`, `jp` is `ja`. */
const goodLanguage = (tag: string) => /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(tag) && !/^(cn|jp)(-|$)/i.test(tag);

/** Mistakes in the fits, groups and folder descriptions of a library or package. Nothing refuses a file because of them:
 *  show them to whoever writes the fit. */
export function findMistakes(library: Library): Mistake[] {
  const found: Mistake[] = [];
  const report = (code: MistakeCode, path: string) => { found.push({ code, path }); };
  const name = (value: unknown, path: string) => { if (typeof value !== 'string' || !value.trim()) report('NO_NAME', `${path}.name`); };
  const item = (type: unknown, path: string) => { if (typeof type !== 'number' || type < 1) report('NO_ITEM', path); };
  const count = (value: unknown, path: string) => { if (typeof value !== 'number' || value < 1 || !Number.isInteger(value)) report('BAD_QUANTITY', path); };
  const unique = (list: { id?: string | null }[] | undefined, path: string, ids = new Set<string>()) => {
    list?.forEach(({ id }, index) => {
      if (typeof id !== 'string') return;
      if (ids.has(id)) report('DUPLICATE_ID', `${path}[${index}].id`);
      ids.add(id);
    });
    return ids;
  };
  /** `i18n` and `language` of the value and everything in it; `ui` and old states are not for reading. */
  const languages = (value: unknown, path: string): void => {
    if (Array.isArray(value)) return value.forEach((entry, index) => languages(entry, `${path}[${index}]`));
    if (!isObject(value)) return;
    if (typeof value.language === 'string' && !goodLanguage(value.language)) report('BAD_LANGUAGE', `${path}.language`);
    for (const key of Object.keys(value).sort()) {
      if (key === 'i18n') { for (const tag of Object.keys(value.i18n ?? {}).sort()) if (!goodLanguage(tag)) report('BAD_LANGUAGE', `${path}.i18n.${tag}`); }
      else if (key !== 'ui' && key !== 'history') languages(value[key], `${path}.${key}`);
    }
  };
  const fitExists = (ref: { fit_id: string; variant_id?: string }, path: string) => {
    if (!has(library.fits, ref.fit_id)) report('MISSING_RECORD', `${path}.fit_id`);
    else if (ref.variant_id != null && !library.fits[ref.fit_id]!.variants?.some(({ id }) => id === ref.variant_id)) report('MISSING_RECORD', `${path}.variant_id`);
  };

  const contents = (fit: Fit, alternatives: Alternative[] = [], branches: Branch[] = [], active: string | null | undefined, path: string) => {
    item(fit.ship.type_id, `${path}.fit.ship.type_id`);
    const known = unique(alternatives, `${path}.alternatives`), ids = new Set<string>();
    for (const list of ['modules', 'drones', 'fighters', 'cargo'] as const) {
      const entries = (fit[list] ?? []) as (JsonObject & { id?: string; type_id: number; alt_id?: string | null })[];
      unique(entries, `${path}.fit.${list}`, ids);
      entries.forEach((entry, index) => {
        const at = `${path}.fit.${list}[${index}]`;
        item(entry.type_id, `${at}.type_id`);
        if (list !== 'modules') count(entry.quantity, `${at}.quantity`);
        if (list === 'drones' && typeof entry.active === 'number' && entry.active > (entry.quantity as number)) report('BAD_QUANTITY', `${at}.active`);
        if (entry.alt_id != null && !known.has(entry.alt_id)) report('UNKNOWN_ALTERNATIVE', `${at}.alt_id`);
      });
    }
    fit.implants?.forEach((type, index) => item(type, `${path}.fit.implants[${index}]`));
    fit.boosters?.forEach(({ type_id }, index) => item(type_id, `${path}.fit.boosters[${index}].type_id`));
    alternatives.forEach(({ options }, index) => {
      const at = `${path}.alternatives[${index}].options`;
      if (options.length < 2) report('TOO_FEW_OPTIONS', at);
      options.forEach((option, position) => {
        item(option.type_id, `${at}[${position}].type_id`);
        if (option.quantity != null) count(option.quantity, `${at}[${position}].quantity`);
      });
    });
    const sets = unique(branches, `${path}.branches`);
    branches.forEach((branch, index) => {
      const at = `${path}.branches[${index}]`;
      name(branch.name, at);
      for (const id of Object.keys(branch.picks).sort()) {
        const options = alternatives.find((alternative) => alternative.id === id)?.options;
        if (!options || !options[branch.picks[id]!]) report('BAD_PICK', `${at}.picks.${id}`);
      }
    });
    if (active != null && !sets.has(active)) report('UNKNOWN_BRANCH', `${path}.active_branch`);
  };
  const versions = (list: Version[] | undefined, path: string) => {
    unique(list, `${path}.versions`);
    list?.forEach((version, index) => {
      const at = `${path}.versions[${index}]`;
      name(version.name, at);
      contents(version.fit, version.alternatives, version.branches, null, at);
    });
  };

  const fits = (doc: FitDocument, path: string) => {
    name(doc.name, path);
    contents(doc.fit, doc.alternatives, doc.branches, doc.active_branch, path);
    versions(doc.versions, path);
    unique(doc.variants, `${path}.variants`);
    doc.variants?.forEach((variant, index) => {
      const at = `${path}.variants[${index}]`;
      name(variant.name, at);
      contents(variant.fit, variant.alternatives, variant.branches, variant.active_branch, at);
      versions(variant.versions, at);
    });
    unique(doc.relations, `${path}.relations`);
    const { refs, links } = doc;
    for (const [key, kind] of [['character_id', 'characters'], ['damage_pattern_id', 'damage_patterns'], ['target_profile_id', 'target_profiles']] as const) {
      const id = refs[key];
      // `sde:…` and `pyfa:…` are presets that programs bring along.
      if (id && !has(library[kind], id) && !has(BUILTINS[kind], id) && !id.includes(':')) report('MISSING_RECORD', `${path}.refs.${key}`);
    }
    refs.scenario_ids?.forEach((id, index) => { if (!has(library.scenarios, id) && !has(BUILTINS.scenarios, id)) report('MISSING_RECORD', `${path}.refs.scenario_ids[${index}]`); });
    links.booster_fit_ids?.forEach((id, index) => { if (!has(library.fits, id)) report('MISSING_RECORD', `${path}.links.booster_fit_ids[${index}]`); });
    links.projected_fits?.forEach((link, index) => fitExists(link, `${path}.links.projected_fits[${index}]`));
    languages(doc, path);
  };
  for (const id of Object.keys(library.fits).sort()) fits(library.fits[id]!, `fits.${id}`);
  for (const id of Object.keys(library.groups ?? {}).sort()) {
    const group = library.groups[id]!, path = `groups.${id}`;
    name(group.name, path);
    const actors = unique(group.actors, `${path}.actors`);
    group.actors.forEach((actor, index) => {
      if (actor.count != null) count(actor.count, `${path}.actors[${index}].count`);
      fitExists(actor, `${path}.actors[${index}]`);
    });
    unique(group.relations, `${path}.relations`);
    group.relations.forEach(({ source, targets }, index) => {
      if (!actors.has(source)) report('MISSING_RECORD', `${path}.relations[${index}].source`);
      targets?.forEach((target, position) => { if (!actors.has(target)) report('MISSING_RECORD', `${path}.relations[${index}].targets[${position}]`); });
    });
    languages(group, path);
  }
  for (const kind of ['folder_info', 'characters', 'damage_patterns', 'target_profiles', 'scenarios'] as const) {
    const records = (library[kind] ?? {}) as Record<string, unknown>;
    for (const id of Object.keys(records).sort()) languages(records[id], `${kind}.${id}`);
  }
  return found;
}
