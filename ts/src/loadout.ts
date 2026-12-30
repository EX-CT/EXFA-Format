// Main, variants and versions of a fit, and its texts in other languages (docs/levels.md).
import { applyBranch, applyPicks } from './branches.js';
import { FormatError, type FitDocument, type Library, type ResolveOptions, type Translations, type Variant, type Version } from './types.js';

const MAX_HISTORY = 50;
const clone = <T>(value: T): T => structuredClone(value);
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
/** What the main and each variant have of their own. */
const OWN = ['fit', 'alternatives', 'branches', 'active_branch', 'history', 'versions'] as const;

const variantOf = (doc: FitDocument, id: string): Variant => {
  const variant = doc.variants?.find((candidate) => candidate.id === id);
  if (!variant) throw new FormatError('VARIANT_NOT_FOUND', `Variant not found: ${id}`);
  return variant;
};

/** The document with the chosen variant, version and alternatives as its main. Everything that works on a fit works on
 *  the result; `putLoadout` writes a changed one back. */
export function selectLoadout(doc: FitDocument, { variant, version, branch, picks }: ResolveOptions = {}): FitDocument {
  let result = clone(doc);
  if (variant) {
    const source = clone(variantOf(doc, variant));
    for (const key of OWN) if (source[key] === undefined) delete result[key]; else result[key] = source[key] as never;
  }
  if (version) {
    const source = result.versions?.find((candidate) => candidate.id === version);
    if (!source) throw new FormatError('VERSION_NOT_FOUND', `Version not found: ${version}`);
    Object.assign(result, clone({ fit: source.fit, alternatives: source.alternatives ?? [], branches: source.branches ?? [] }));
    delete result.active_branch;
  }
  if (branch) result = applyBranch(result, branch);
  return picks ? applyPicks(result, picks) : result;
}

/** Writes the main of `edited`, a changed result of `selectLoadout`, back to the variant (none: the main) of `doc`. */
export function putLoadout(doc: FitDocument, variant: string | null | undefined, edited: FitDocument): FitDocument {
  const result = clone(doc), target = variant ? variantOf(result, variant) : result;
  for (const key of OWN) if (edited[key] === undefined) delete target[key]; else target[key] = clone(edited[key]) as never;
  return result;
}

/** Adds a copy of the main, or of the variant `from`, as a new last variant. */
export function addVariant(doc: FitDocument, name: string, from?: string | null, id = uid()): FitDocument {
  const { fit, alternatives, branches } = selectLoadout(doc, { variant: from ?? null });
  const result = clone(doc);
  result.variants = [...(result.variants ?? []), { id, name, fit, alternatives, branches, history: [] }];
  return result;
}

/** The fit a reference means, with the variant as its main; null when there is no such fit or variant. */
export function referencedFit(library: Library, fitId: string, variantId?: string | null): FitDocument | null {
  const doc = Object.hasOwn(library.fits, fitId) ? library.fits[fitId] : undefined;
  if (!doc || !variantId) return doc ?? null;
  return doc.variants?.some((variant) => variant.id === variantId) ? selectLoadout(doc, { variant: variantId }) : null;
}

/** `V` and the number after the highest one in use. */
export function nextVersionName(versions: Version[] = []): string {
  return `V${Math.max(0, ...versions.map(({ name }) => Number(/^V(\d+)$/i.exec(name)?.[1] ?? 0))) + 1}`;
}

export interface ReleaseOptions { name?: string; notes?: string; by?: string; now?: Date; id?: string }

/** Keeps the present main as a new version. For a variant: on the result of `selectLoadout`, then `putLoadout`. */
export function releaseVersion(doc: FitDocument, { name, notes, by, now = new Date(), id = uid() }: ReleaseOptions = {}): FitDocument {
  const result = clone(doc), versions = result.versions ?? [];
  const { fit, alternatives, branches } = clone(doc);
  result.versions = [...versions, {
    id, name: name ?? nextVersionName(versions), at: now.toISOString(), ...(by === undefined ? {} : { by }), ...(notes === undefined ? {} : { notes }),
    fit, alternatives, branches,
  }];
  return result;
}

/** Goes back to a version. The present fit goes into the history first. */
export function restoreVersion(doc: FitDocument, versionId: string, now = new Date(), by?: string): FitDocument {
  const result = selectLoadout(doc, { version: versionId });
  result.history = [...result.history, { at: now.toISOString(), ...(by === undefined ? {} : { by }), fit: clone(doc.fit) }].slice(-MAX_HISTORY);
  return result;
}

/** A record with its texts in the language, as far as the author wrote them: `zh-CN`, then `zh`, then the author's own. */
export function localized<T extends { i18n?: Translations }>(record: T, language: string): T {
  const { i18n } = record;
  if (!i18n) return record;
  const texts = [language, language.split('-')[0]!].map((tag) => Object.keys(i18n).find((key) => key.toLowerCase() === tag.toLowerCase()))
    .flatMap((key) => (key ? [Object.fromEntries(Object.entries(i18n[key]!).filter(([, text]) => text !== '' && text !== null))] : [])).reverse();
  return Object.assign({}, record, ...texts) as T;
}

/** What a tag of the record is called in the language; the tag itself without a translation. */
export function tagName(record: { i18n?: Translations }, tag: string, language: string): string {
  const names = localized(record, language) as { tag_names?: Record<string, string> };
  return (names.tag_names && Object.hasOwn(names.tag_names, tag) && names.tag_names[tag]) || tag;
}
