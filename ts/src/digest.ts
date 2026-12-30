import { defaultFit } from './branches.js';
import type { Fit, FitDocument, Group, JsonObject, Mutation, Package, Variant } from './types.js';

// SHA-256 (FIPS 180-4). WebCrypto is asynchronous and missing on plain http pages; this is for content, not for secrets.
const K = new Uint32Array(64), H0 = new Uint32Array(8);
{
  // Fractional parts of the cube and square roots of the first primes.
  const frac = (x: number) => ((x - Math.floor(x)) * 0x100000000) | 0;
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (!prime) continue;
    if (i < 8) H0[i] = frac(Math.sqrt(n));
    K[i++] = frac(Math.cbrt(n));
  }
}

export function sha256(text: string): string {
  const input = new TextEncoder().encode(text);
  const data = new Uint8Array((((input.length + 8) >> 6) + 1) << 6);
  data.set(input);
  data[input.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(data.length - 8, Math.floor(input.length / 0x20000000));
  view.setUint32(data.length - 4, input.length << 3);
  const h = H0.slice(), w = new Uint32Array(64);
  const rotate = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < data.length; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = view.getUint32(at + i * 4); continue; }
      const a = w[i - 15]!, b = w[i - 2]!;
      w[i] = w[i - 16]! + (rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3)) + w[i - 7]! + (rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, last] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (last + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      last = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, last].forEach((value, i) => { h[i] = h[i]! + value; });
  }
  return [...h].map((value) => value.toString(16).padStart(8, '0')).join('');
}

/** Drops members that are null, [] or {} (inner ones first); undefined when nothing is left. */
function essential(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => essential(item) ?? (Array.isArray(item) ? [] : item && typeof item === 'object' ? {} : null));
  if (!value || typeof value !== 'object') return value ?? undefined;
  const entries: [string, unknown][] = [];
  for (const [key, member] of Object.entries(value)) {
    const kept = essential(member);
    if (kept !== undefined && !(Array.isArray(kept) && !kept.length)) entries.push([key, kept]);
  }
  return entries.length ? new Map(entries) : undefined;
}

function serialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`;
  // Default sort compares UTF-16 code units, as RFC 8785 asks.
  if (value instanceof Map) return `{${[...value.keys()].sort().map((key: string) => `${JSON.stringify(key)}:${serialize(value.get(key))}`).join(',')}}`;
  if (value && typeof value === 'object') return '{}';
  return JSON.stringify(value);
}

/** The text digests are made of (docs/sharing.md §3): no empty members, then RFC 8785. */
export const canonicalText = (value: unknown): string => serialize(essential(value) ?? (Array.isArray(value) ? [] : value === null || value === undefined ? null : {}));

export const digest = (value: unknown): string => `sha256:${sha256(canonicalText(value))}`;

/** Digest of what is shared, without the site's `publication`. */
export function packageDigest(pkg: Package): string {
  const { publication: _, ...rest } = pkg;
  return digest(rest);
}

/** Changes when somebody changes the record in their library; folder, order, language, tags, relations, the chosen character and the
 *  chosen alternatives do not count. */
export function recordDigest(record: FitDocument | Group): string {
  if (record.format === 'exfa/group@1') {
    const { name, notes, warning, i18n, actors, relations } = record as Group;
    return digest({ name, notes, warning, i18n, actors, relations });
  }
  const own = ({ name, notes, warning, i18n, fit, alternatives, branches, versions }: FitDocument | Variant) =>
    ({ name, notes, warning, i18n, fit: defaultFit({ fit, alternatives }), alternatives, branches, versions });
  const doc = record as FitDocument, { character_id: _, ...others } = doc.refs ?? {};
  return digest({ ...own(doc), main: doc.main, variants: doc.variants?.map((variant) => ({ id: variant.id, ...own(variant) })), links: doc.links, refs: others });
}

/** The lines the loadout key is made of. */
export function loadoutText(fit: Fit): string {
  const totals = new Map<string, number>();
  const add = (kind: string, item: JsonObject, count: number) => {
    const mutation = item.mutation as Mutation | null | undefined;
    const line = `${kind} ${item.type_id}${mutation ? ` ${mutation.base_type_id} ${mutation.mutaplasmid_type_id}` : ''}`;
    totals.set(line, (totals.get(line) ?? 0) + count);
  };
  for (const item of fit.modules ?? []) add(`module ${item.slot}`, item, 1);
  for (const item of fit.drones ?? []) add('drone', item, item.quantity);
  for (const item of fit.fighters ?? []) add('fighter', item, item.quantity);
  const lines = [...totals].map(([line, total]) => `${line} x${total}`);
  return ['exfa/loadout@1', ...[...lines, `ship ${fit.ship.type_id}`].sort()].join('\n');
}

/** The same ship with the same things fitted has the same key, whatever the order, ammunition, cargo or implants. */
export const loadoutKey = (fit: Fit): string => `sha256:${sha256(loadoutText(fit))}`;
