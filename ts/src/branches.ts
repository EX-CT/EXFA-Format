// Alternatives: items of a fit that may be replaced, and named sets of choices (docs/levels.md §4).
import { canonicalText } from './digest.js';
import { FormatError, type Alternative, type AlternativeOption, type AlternativeReason, type Branch, type Fit, type FitDocument, type Mutation } from './types.js';

/** `item`: position in the list. */
export type AlternativeTarget = { list: 'modules' | 'drones' | 'fighters' | 'cargo' | 'implants' | 'boosters'; index: number };
/** Alternative id -> position of the option. */
export type Picks = Record<string, number>;

type Obj = Record<string, unknown>;
/** What the functions here need of a fit document, a variant or a version. */
type Loadout = Pick<FitDocument, 'fit' | 'alternatives'>;
/** Lists whose items name their alternative with `alt_id`. */
const LISTS = ['modules', 'drones', 'fighters', 'cargo'] as const;
const BARE = ['implants', 'boosters'] as const;
type ItemList = (typeof LISTS)[number];

const clone = <T>(value: T): T => structuredClone(value);
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The option with what it takes over from the first one. */
function complete(alternative: Alternative, index: number): AlternativeOption | undefined {
  const option = alternative.options[index], first = alternative.options[0];
  if (!option || !first) return undefined;
  const result = { ...option };
  for (const key of ['charge_type_id', 'quantity', 'state'] as const) if (!Object.hasOwn(option, key) && Object.hasOwn(first, key)) result[key] = first[key] as never;
  return result;
}

function put<T extends Obj>(item: T, option: AlternativeOption, list: ItemList): T {
  const result: Obj = { ...item, type_id: option.type_id };
  if (option.mutation) result.mutation = clone(option.mutation); else delete result.mutation;
  if (list === 'modules') {
    if (Object.hasOwn(option, 'charge_type_id')) result.charge_type_id = option.charge_type_id;
    if (option.state) result.state = option.state;
  } else if (typeof option.quantity === 'number') {
    result.quantity = option.quantity;
    if (typeof item.active === 'number') result.active = item.active === item.quantity ? option.quantity : Math.min(item.active, option.quantity);
  }
  return result as T;
}

/** `exact`: also the same rolled values. An option without any is still what a rolled item of its type was chosen as. */
function matches(item: Obj, option: AlternativeOption, list: ItemList, exact: boolean): boolean {
  return option.type_id === item.type_id
    && !(list === 'modules' && Object.hasOwn(option, 'charge_type_id') && (option.charge_type_id ?? null) !== (item.charge_type_id ?? null))
    && !(list !== 'modules' && typeof option.quantity === 'number' && option.quantity !== item.quantity)
    && (!(exact || option.mutation) || canonicalText(option.mutation ?? null) === canonicalText(item.mutation ?? null));
}
const chosen = (item: Obj, alternative: Alternative, list: ItemList, exact: boolean) => {
  const find = (strict: boolean) => alternative.options.findIndex((_, index) => matches(item, complete(alternative, index)!, list, strict));
  const index = find(true);
  return index < 0 && !exact ? find(false) : index;
};

/** The fit with the option `want` says in the place of every alternative; undefined leaves the item as it is. */
function choose({ fit, alternatives }: Loadout, want: (alternative: Alternative, current: number) => number | undefined, exact = false): Fit {
  const result = clone(fit), byId = new Map(alternatives.map((alternative) => [alternative.id, alternative]));
  for (const list of LISTS) {
    const items = result[list] as unknown as Obj[];
    items.forEach((item, index) => {
      const alternative = typeof item.alt_id === 'string' ? byId.get(item.alt_id) : undefined;
      if (!alternative) return;
      const pick = want(alternative, chosen(item, alternative, list, exact)), option = pick === undefined ? undefined : complete(alternative, pick);
      if (option) items[index] = put(item, option, list);
    });
  }
  for (const alternative of alternatives) {
    if (!alternative.list || !BARE.includes(alternative.list)) continue;
    const items = result[alternative.list] as (number | Obj)[];
    const typeOf = (item: number | Obj) => (typeof item === 'number' ? item : item.type_id);
    const at = items.findIndex((item) => alternative.options.some((option) => option.type_id === typeOf(item)));
    if (at < 0) continue;
    const pick = want(alternative, alternative.options.findIndex((option) => option.type_id === typeOf(items[at]!)));
    const option = pick === undefined ? undefined : alternative.options[pick], item = items[at]!;
    if (!option || option.type_id === typeOf(item)) continue;
    items[at] = typeof item === 'number' ? option.type_id : { ...item, type_id: option.type_id, side_effects: clone(option.side_effects ?? []) };
  }
  return result;
}

/** The fit with every first option: what the author chose. Items that are none of the options stay as they are. */
export const defaultFit = (loadout: Loadout): Fit =>
  loadout.alternatives?.length ? choose(loadout, (_, current) => (current > 0 ? 0 : undefined), true) : clone(loadout.fit);

/** The options chosen at the moment. Alternatives whose item is none of the options are left out. */
export function currentPicks(loadout: Loadout): Picks {
  const picks: Picks = {}, mixed = new Set<string>();
  choose(loadout, ({ id }, current) => {
    if (current < 0 || (Object.hasOwn(picks, id) && picks[id] !== current)) mixed.add(id); else picks[id] = current;
    return undefined;
  });
  for (const id of mixed) delete picks[id];
  return picks;
}

/** The first option with this reason, for every alternative that has one. */
export function picksFor(loadout: Pick<FitDocument, 'alternatives'>, reason: AlternativeReason): Picks {
  return Object.fromEntries(loadout.alternatives.flatMap(({ id, options }) => {
    const index = options.findIndex((option) => option.reason === reason);
    return index < 0 ? [] : [[id, index]];
  }));
}

/** Switches the named alternatives and leaves the others as they are. */
export function applyPicks(doc: FitDocument, picks: Picks): FitDocument {
  return { ...clone(doc), fit: choose(doc, ({ id }) => (Object.hasOwn(picks, id) ? picks[id] : undefined)) };
}

export function applyBranch(doc: FitDocument, branchId: string): FitDocument {
  const branch = doc.branches.find((candidate) => candidate.id === branchId);
  if (!branch) throw new FormatError('BRANCH_NOT_FOUND', `Branch not found: ${branchId}`);
  return { ...applyPicks(doc, branch.picks), active_branch: branchId };
}

export function captureBranch(doc: FitDocument, name: string): FitDocument {
  const branch: Branch = { id: newId(), name, picks: currentPicks(doc) };
  const result = clone(doc);
  result.branches.push(branch);
  return result;
}

/** Lets the item be replaced by other types. What is there now becomes the first option. */
export function addAlternative(doc: FitDocument, target: AlternativeTarget, options: (number | AlternativeOption)[], id = newId()): FitDocument {
  const result = clone(doc), { list, index } = target;
  const items = result.fit[list] as unknown as (number | Obj)[], item = items[index];
  if (item === undefined) throw new FormatError('ITEM_NOT_FOUND', `No ${list} item at index ${index}`);
  const bare = list === 'implants' || list === 'boosters';
  const typeId = (typeof item === 'number' ? item : item.type_id) as number;

  let alternative = result.alternatives.find((candidate) => (bare
    ? candidate.list === list && candidate.options.some((option) => option.type_id === typeId)
    : candidate.id === (item as Obj).alt_id));
  if (!alternative) {
    const first: AlternativeOption = { type_id: typeId };
    if (list === 'boosters' && ((item as Obj).side_effects as number[] | undefined)?.length) first.side_effects = clone((item as Obj).side_effects as number[]);
    if (!bare) {
      const { charge_type_id, quantity, mutation } = item as Obj;
      if (list === 'modules' && charge_type_id !== undefined) first.charge_type_id = charge_type_id as number | null;
      if (list !== 'modules' && typeof quantity === 'number') first.quantity = quantity;
      if (mutation) first.mutation = clone(mutation) as Mutation;
    }
    alternative = { id, ...(bare ? { list } : {}), options: [first] };
    result.alternatives.push(alternative);
  }
  for (const entry of options) {
    const option = typeof entry === 'number' ? { type_id: entry } : clone(entry);
    // The same item may come twice, with other ammunition or another number.
    if (Object.keys(option).length === 1 && alternative.options.some((held) => held.type_id === option.type_id)) continue;
    alternative.options.push(option);
  }
  if (!bare) {
    const altId = alternative.id, { group } = item as Obj;
    (item as Obj).alt_id = altId;
    if (list === 'modules' && group != null) for (const sibling of result.fit.modules) if (sibling.group === group) sibling.alt_id = altId;
  }
  return result;
}

/** Takes an option away. Where it was chosen the first one takes its place; the last option left ends the alternative. */
export function removeOption(doc: FitDocument, alternativeId: string, index: number): FitDocument {
  const alternative = doc.alternatives.find((candidate) => candidate.id === alternativeId);
  if (!alternative?.options[index]) return clone(doc);
  const next = index === 0 ? 1 : 0;
  const result = { ...clone(doc), fit: choose(doc, (candidate, current) => (candidate.id === alternativeId && current === index ? next : undefined)) };
  if (alternative.options.length <= 2) return removeAlternative(result, alternativeId);
  const held = result.alternatives.find((candidate) => candidate.id === alternativeId)!;
  // The new first option has to name what the others took over from the old one.
  if (index === 0) held.options[1] = complete(alternative, 1)!;
  held.options.splice(index, 1);
  for (const { picks } of result.branches) {
    const pick = picks[alternativeId];
    if (pick === index) delete picks[alternativeId]; else if (pick !== undefined && pick > index) picks[alternativeId] = pick - 1;
  }
  return result;
}

export function removeAlternative(doc: FitDocument, alternativeId: string): FitDocument {
  const result = clone(doc);
  result.alternatives = result.alternatives.filter((alternative) => alternative.id !== alternativeId);
  for (const list of LISTS) for (const item of result.fit[list] as { alt_id?: string | null }[]) if (item.alt_id === alternativeId) delete item.alt_id;
  for (const branch of result.branches) delete branch.picks[alternativeId];
  return result;
}

/** Whether something else is chosen than the active branch says. */
export function branchDiverged(doc: FitDocument): boolean {
  const branch = doc.branches.find((candidate) => candidate.id === doc.active_branch);
  if (!branch) return false;
  let diverged = false;
  const seen = new Set<string>();
  choose(doc, ({ id }, current) => { seen.add(id); if (branch.picks[id] !== undefined && branch.picks[id] !== current) diverged = true; return undefined; });
  return diverged || doc.alternatives.some(({ id }) => branch.picks[id] !== undefined && !seen.has(id));
}
