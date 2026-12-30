// The shared cases are in fixtures/sharing.json (docs/sharing.md); this file also says what their results have to mean.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  canonicalText, checkPackage, cleanPackage, digest, installPackage, loadoutKey, mergePackage, packageDigest, parsePackage, sharePackage,
  type FitDocument, type Library, type Package,
} from '../src';
import { sha256 } from '../src/digest';
import { BUILTINS } from '../src/builtins';
import { PACKAGE_SHAPE } from '../src/package-shape';
import { loadFormatSchemas } from '../scripts/engine-schema.mjs';

const file = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const fixture = JSON.parse(file('fixtures/sharing.json'));
const caught = <T>(run: () => T) => { try { return run(); } catch (error) { return { error: (error as { code: string }).code }; } };
const same = (a: unknown, b: unknown) => expect(canonicalText(a)).toBe(canonicalText(b));
const good = (): Package => structuredClone(fixture.share[0].expected.package);

function play(item: { library: Library; steps: Record<string, any>[] }) {
  const library = structuredClone(item.library), results: any[] = [], states: Library[] = [];
  let next = 0;
  item.steps.forEach((step, index) => {
    if (step.remove) delete (library as any)[step.remove.kind][step.remove.id];
    else if (step.set) {
      const { refs, ...values } = step.set.values, record = (library as any)[step.set.kind][step.set.id];
      Object.assign(record, values);
      if (refs) record.refs.character_id = refs;
    } else results.push(caught(() => installPackage(library, step.install, { now: new Date(index ? fixture.later : fixture.now), newId: () => `n${++next}` })));
    states.push(structuredClone(library));
  });
  return { library, results, states };
}
const flow = (name: string) => play(fixture.install.find((item: { name: string }) => item.name === name));

describe('shared cases', () => {
  for (const item of fixture.share) it(`share: ${item.name}`, () => {
    const got = caught(() => { const pkg = sharePackage(fixture.library, item.root, { characters: item.characters ?? 'none' }); return { package: pkg, digest: packageDigest(pkg) }; });
    same(got, item.expected);
  });
  for (const item of fixture.check) it(`check: ${item.name}`, () => { expect(checkPackage(item.value)).toEqual(item.problems); });
  for (const item of fixture.install) it(`install: ${item.name}`, () => { const got = play(item); same(got.results, item.results); same(got.library, item.expected); });
  for (const item of fixture.loadout) it(`loadout: ${item.name}`, () => { expect(loadoutKey(item.a)).toBe(item.key); expect(loadoutKey(item.a) === loadoutKey(item.b)).toBe(item.same); });
  it('digests', () => { for (const item of fixture.digests) expect(digest(item.value)).toBe(item.digest); });
});

describe('digest', () => {
  it('is SHA-256', () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 70000]) {
      const text = Array.from({ length }, (_, i) => String.fromCharCode(33 + ((i * 7) % 90))).join('') + (length % 2 ? '裂谷😀' : '');
      expect(sha256(text)).toBe(createHash('sha256').update(text).digest('hex'));
    }
  });
  it('writes canonical text as the document says', () => {
    expect(canonicalText({ b: 1, a: { x: null, y: [], z: {} }, c: [null, {}, []], d: 1e21 })).toBe('{"b":1,"c":[null,{},[]],"d":1e+21}');
  });
});

describe('what leaves the computer', () => {
  it('holds nothing private', () => {
    for (const item of fixture.share) {
      const text = JSON.stringify(item.expected);
      for (const secret of ['Real Name', '真名', '90000001', 'Secret op', 'alts', 'private', 'Not shared', '"modified"', '"relations":[{"id":"r","kind":"counters"', ...(item.root.kind === 'folder' ? [] : ['"folder"', '"order"', '"at"'])]) expect(text, item.name).not.toContain(secret);
      expect(text.includes('3301')).toBe(item.characters === 'skills');
    }
  });
  it('is not changed by cleaning it again, and cleaning removes an uploaded publication', () => {
    const pkg = good();
    expect(packageDigest(cleanPackage(pkg))).toBe(packageDigest(pkg));
    expect(cleanPackage({ ...pkg, publication: { id: 'x', revision: 1 } }).publication).toBeUndefined();
  });
  it('does not change the library', () => {
    const before = structuredClone(fixture.library);
    sharePackage(before, { kind: 'group', id: 'g' }, { characters: 'skills' });
    expect(before).toEqual(fixture.library);
  });
});

describe('installing', () => {
  it('never changes or removes what the user has', () => {
    for (const item of fixture.install) {
      const { library } = play(item);
      for (const [id, fit] of Object.entries(item.library.fits)) expect(library.fits[id]).toEqual(fit);
      for (const kind of ['characters', 'damage_patterns'] as const) for (const [id, record] of Object.entries(item.library[kind])) expect(library[kind][id]).toEqual(record);
    }
  });
  it('keeps the place, character, tags and earlier version when a fit is updated', () => {
    const { library, results } = flow('the next revision'), fit = library.fits.n1!;
    expect(results[1].updated).toEqual([{ kind: 'fit', id: 'n1' }]);
    expect(fit).toMatchObject({ folder: 'Mine', tags: ['mine', 'cheap'], created: fixture.now, modified: fixture.later, origin: { revision: 2 } });
    expect(fit.refs.character_id).toBe('pilot');
    expect(fit.fit.modules).toHaveLength(2);
    expect(fit.history.at(-1)!.fit.modules).toHaveLength(1);
  });
  it('puts a set where it was, with its description, and leaves both to the user afterwards', () => {
    const first = flow('a published set').library;
    expect(first.fits.n2).toMatchObject({ name: 'Full', folder: 'Doctrine/TLA', order: 3, language: 'en', i18n: { zh: { tag_names: { armor: '装甲' } } }, variants: [{ id: 'navy', history: [] }], versions: [{ name: 'V1' }] });
    expect(first.fits.n1).toMatchObject({ name: 'Booster' }); expect(first.fits.n1!.folder).toBeUndefined();
    expect(first.groups.n3).toMatchObject({ folder: 'doctrine/tla', actors: [{ fit_id: 'n2', variant_id: 'navy' }] });
    expect(first.folder_info).toEqual({ 'Doctrine/TLA': { format: 'exfa/folder@1', notes: 'for all', order: 2, language: 'en', i18n: { zh: { notes: '给所有人' } } } });
    const { library, results } = flow('the next revision of a set I arranged my way'), fit = library.fits.n2!;
    expect(results[0].root).toEqual({ kind: 'folder', id: 'Doctrine/TLA' });
    expect(results[1].updated).toContainEqual({ kind: 'fit', id: 'n2' });
    expect(fit).toMatchObject({ folder: 'Mine/Here', order: 3, relations: [{ id: 'q' }], history: [], versions: [{ name: 'V1' }, { name: 'V2' }], variants: [{ id: 'navy' }, { id: 'new', history: [] }] });
    expect(fit.variants![0]!.history.map((entry) => entry.fit.implants)).toEqual([[]]);
    expect(library.folder_info!['Doctrine/TLA']!.notes).toBe('for all');
  });
  it('takes each description once, and that of a collection only with the collection', () => {
    const shared = (name: string) => Object.keys(fixture.share.find((item: { name: string }) => item.name === name).expected.package.library.folder_info);
    expect(shared('a set')).toEqual(['Doctrine/TLA']);
    expect(shared('a collection, written differently')).toEqual(['Doctrine', 'Doctrine/TLA']);
  });
  it('shares a fleet in all its languages', () => {
    const { package: pkg } = fixture.share.find((item: { name: string }) => item.name === 'a group').expected;
    expect(pkg.library.groups.g).toMatchObject({ warning: 'needs three', language: 'en', i18n: { zh: { name: '小队' } }, actors: [{ i18n: { zh: { role: '抓人' } } }, {}], relations: [{ i18n: { zh: { notes: '先打' } } }] });
    expect(pkg.library.damage_patterns.guristas.i18n.zh.name).toBe('古斯塔斯');
    expect(flow('a translated name is content').results[1].kept).toEqual([{ kind: 'group', id: 'n4' }]);
    expect(flow('a place in an order nobody asked for').library.fits.a!.order).toBeUndefined();
  });
  it('tells a choice from a change', () => {
    expect(flow('choosing an alternative is not a change').results[1]).toMatchObject({ kept: [], updated: [{ id: 'n2' }] });
    expect(flow('a changed variant is a changed fit').results[1].kept).toContainEqual({ kind: 'fit', id: 'n2' });
    expect(flow('relations of others are not taken over').library.fits.a!.relations).toBeUndefined();
  });
  it('leaves a changed fit alone and does so only once', () => {
    const { library, results, states } = flow('the next revision after a change of my own');
    expect(library.fits.n1).toEqual(states[1]!.fits.n1);
    expect(results[1].kept).toEqual([{ kind: 'fit', id: 'n1' }]);
    expect(results[2]).toMatchObject({ added: [], updated: [], kept: [] });
  });
  it('leaves a fleet with a changed ship alone', () => {
    const { library, results, states } = flow('a group after I changed one of its ships');
    expect(library.groups.n4).toEqual(states[1]!.groups.n4);
    expect(library.groups.n4!.actors[0]!.fit_id).toBe('n1');
    expect(Object.keys(library.groups)).toHaveLength(2);
    expect(results.at(-1)).toMatchObject({ added: [], updated: [], kept: [] });
  });
  it('gives a complete library: every reference exists', () => {
    for (const item of fixture.install) {
      const { library } = play(item), fits = Object.values(library.fits) as FitDocument[];
      for (const fit of fits) {
        for (const id of fit.links.booster_fit_ids) expect(library.fits[id]).toBeDefined();
        for (const id of fit.refs.scenario_ids) expect(library.scenarios[id]).toBeDefined();
      }
    }
  });
  it('does not change the package', () => {
    const pkg = good(), library = structuredClone(fixture.install[0].library);
    installPackage(library, pkg); installPackage(library, pkg);
    expect(pkg).toEqual(good());
  });
});

describe('parsePackage', () => {
  it('reads a file and refuses bad ones', () => {
    expect(parsePackage('\ufeff' + JSON.stringify(good()))).toEqual(good());
    expect(caught(() => parsePackage(JSON.stringify(good()).replace('Rifter', '\\ud800')))).toEqual({ error: 'WRONG_TYPE' });
    expect(caught(() => parsePackage('{'))).toEqual({ error: 'NOT_JSON' });
    expect(caught(() => parsePackage(' '.repeat(2 * 1024 * 1024 + 1)))).toEqual({ error: 'TOO_LARGE' });
  });
});

describe('the tables agree', () => {
  let schemas: Awaited<ReturnType<typeof loadFormatSchemas>>;
  beforeAll(async () => { schemas = await loadFormatSchemas(); });
  it('Rust has the same shape table', () => { expect(JSON.parse(file('rust/src/package-shape.json'))).toEqual(PACKAGE_SHAPE); });
  it('Rust has the same built-in records', () => { expect(JSON.parse(file('rust/src/builtins.json'))).toEqual(BUILTINS); });
  it('shared packages and installed libraries follow the schemas', () => {
    for (const item of fixture.share) if (item.expected.package) expect(schemas.validatePackage!(item.expected.package), JSON.stringify(schemas.validatePackage!.errors)).toBe(true);
    for (const item of fixture.install) for (const { install } of item.steps) if (install && !checkPackage(install).length) expect(schemas.validatePackage!(install), JSON.stringify(schemas.validatePackage!.errors)).toBe(true);
    for (const item of fixture.install) expect(schemas.validateLibrary!(play(item).library), JSON.stringify(schemas.validateLibrary!.errors)).toBe(true);
  });
  it('mergePackage still moves everything between own libraries', () => {
    const target = structuredClone(fixture.install[0].library) as Library;
    mergePackage(target, good());
    expect(target.fits.a).toBeDefined();
  });
});
