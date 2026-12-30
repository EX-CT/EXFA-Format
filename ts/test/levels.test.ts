// The shared cases are in fixtures/levels.json (docs/levels.md); this file also says what their results have to mean.
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addAlternative, addBuiltins, addVariant, applyPicks, branchDiverged, canonicalText, currentPicks, defaultFit, findMistakes, fromFiles, listCollections, localized, moveFolder, nextVersionName,
  picksFor, putLoadout, recordDigest, recordHistory, releaseVersion, removeOption, resolve, restoreVersion, selectLoadout, tagName, toFiles, type FitDocument, type Library,
} from '../src';
import { loadFormatSchemas } from '../scripts/engine-schema.mjs';

const fixture = JSON.parse(readFileSync(new URL('../../fixtures/levels.json', import.meta.url), 'utf8'));
const attempt = (run: () => unknown) => { try { return run(); } catch (error) { return { error: (error as { code: string }).code }; } };
const same = (a: unknown, b: unknown) => expect(canonicalText(a)).toBe(canonicalText(b));
const paladin = fixture.select[0].doc as FitDocument;
const result = (name: string): FitDocument => fixture.steps.find((item: { name: string }) => item.name === name).expected;

function play(start: FitDocument, steps: Record<string, any>[]): FitDocument {
  let doc = structuredClone(start);
  for (const step of steps) {
    const view = selectLoadout(doc, { variant: step.variant }), now = new Date(step.now);
    const put = (next: FitDocument) => { doc = putLoadout(doc, step.variant, next); };
    if (step.op === 'variant') doc = addVariant(doc, step.name, step.variant, step.id);
    else if (step.op === 'release') put(releaseVersion(view, { id: step.id, name: step.name, notes: step.notes, by: step.by, now }));
    else if (step.op === 'restore') put(restoreVersion(view, step.version, now, step.by));
    else if (step.op === 'edit') put(recordHistory(view, { ...view, fit: { ...view.fit, ...step.fit } }, now));
    else if (step.op === 'pick') put(recordHistory(view, applyPicks(view, step.picks), now));
    else if (step.op === 'alternative') put(addAlternative(view, step.target, step.options, step.id));
    else put(removeOption(view, step.alternative, step.index));
  }
  return doc;
}

describe('shared cases', () => {
  for (const item of fixture.select) it(`select: ${item.name}`, () => same(attempt(() => selectLoadout(item.doc, item.options)), item.expected));
  for (const item of fixture.choices) it(`choices: ${item.name}`, () => {
    same(defaultFit(item.doc), item.fit);
    expect([currentPicks(item.doc), picksFor(item.doc, 'budget'), recordDigest(item.doc)]).toEqual([item.picks, item.budget, item.digest]);
  });
  for (const item of fixture.steps) it(`steps: ${item.name}`, () => same(play(item.doc, item.steps), item.expected));
  for (const item of fixture.places) it(`places: ${item.name}`, () => same(listCollections(item.library), item.expected));
  for (const item of fixture.moves) it(`move: ${item.name}`, () => {
    const library = structuredClone(fixture.places[1].library) as Library;
    same(attempt(() => { moveFolder(library, item.from, item.to); return library; }), item.expected);
    if (item.expected.error) same(library, fixture.places[1].library);
  });
  for (const item of fixture.requests) it(`request: ${item.id} ${JSON.stringify(item.options)}`, () => same(attempt(() => resolve(fixture.library, item.id, item.options)), item.expected));
  for (const item of fixture.texts) it(`text in ${item.language}`, () => { const { name, notes = '' } = localized(item.record as FitDocument, item.language); expect([name, notes]).toEqual([item.name, item.notes]); });
  for (const item of fixture.tags) it(`tag ${item.tag} in ${item.language}`, () => expect(tagName(item.record, item.tag, item.language)).toBe(item.name));
  for (const item of fixture.mistakes) it(`mistakes: ${item.name}`, () => expect(findMistakes(item.library)).toEqual(item.expected));
});

describe('languages', () => {
  it('has a place for a second language wherever the format has words', () => {
    const missing: string[] = [];
    let seen = 0;
    const look = (schema: any, path: string): void => {
      if (!schema || typeof schema !== 'object') return;
      const words = schema.properties && ['name', 'notes', 'note', 'warning', 'label', 'role'].filter((key) => schema.properties[key]?.type === 'string');
      if (words?.length) { seen++; if (!schema.properties.i18n) missing.push(path); }
      for (const [key, value] of Object.entries(schema)) if (key !== 'translations') look(value, `${path}/${key}`);
    };
    // Series are superseded, and the author in a publication is a proper name.
    for (const name of readdirSync(new URL('../../schema/', import.meta.url))) {
      if (name !== 'series.schema.json') look(JSON.parse(readFileSync(new URL(`../../schema/${name}`, import.meta.url), 'utf8')), name);
    }
    expect(missing.filter((path) => !path.includes('/author'))).toEqual([]);
    expect(seen).toBeGreaterThan(15);
  });
  it('has names in English and Chinese for what is built in, and leaves records of the user alone', () => {
    const library = structuredClone(fixture.places[0].library) as Library;
    library.damage_patterns.em = { id: 'em', name: 'mine', em: 1, thermal: 0, kinetic: 0, explosive: 0 };
    addBuiltins(library);
    expect(library.damage_patterns.em.name).toBe('mine');
    const records = [library.characters, library.damage_patterns, library.target_profiles, library.scenarios].flatMap((map) => Object.values(map)).filter(({ builtin }) => builtin);
    expect(records).toHaveLength(13);
    for (const record of records) expect(localized(record, 'zh').name).toMatch(/[\u4e00-\u9fff]/);
  });
});

describe('variants and versions', () => {
  it('does not change its arguments, and an unchanged variant written back changes nothing', () => {
    const before = structuredClone(paladin);
    expect(putLoadout(paladin, 'navy', selectLoadout(paladin, { variant: 'navy' }))).toEqual(before);
    expect(putLoadout(paladin, null, selectLoadout(paladin))).toEqual(before);
    for (const item of fixture.steps) { const doc = structuredClone(item.doc); play(doc, item.steps); expect(doc).toEqual(item.doc); }
    expect(paladin).toEqual(before);
  });
  it('keeps a version when the fit changes afterwards', () => {
    const doc = result('a variant is a copy that goes its own way');
    expect([doc.fit.implants, ...doc.variants!.map((variant) => variant.fit.implants)]).toEqual([[2], [1], [1]]);
    const released = releaseVersion(paladin, { name: 'Now' }), later = removeOption(released, 'gun', 0);
    same(selectLoadout(later, { version: released.versions!.at(-1)!.id }).fit, paladin.fit);
  });
  it('numbers versions', () => {
    const names = (...list: string[]) => nextVersionName(list.map((name) => ({ name }) as never));
    expect([names(), names('V1', 'V3'), names('v2', 'Final'), names('V2 beta')]).toEqual(['V1', 'V4', 'V3', 'V1']);
  });
});

describe('alternatives', () => {
  it('counts everything switched as the same fit, and one item changed by hand as another', () => {
    const [chosen, switched, byHand, half] = fixture.choices.map((item: { digest: string }) => item.digest);
    expect(switched).toBe(chosen); expect(half).toBe(chosen); expect(byHand).not.toBe(chosen);
  });
  it('goes there and back', () => {
    for (const [id, length] of [['gun', 3], ['cap', 2], ['drone', 2], ['ammo', 2], ['implant', 2], ['pill', 2]] as const) {
      for (let index = 0; index < length; index++) {
        const there = applyPicks(paladin, { [id]: index });
        expect(currentPicks(there)[id]).toBe(index);
        same(applyPicks(there, { [id]: 0 }).fit, paladin.fit);
        same(defaultFit(there), paladin.fit);
      }
    }
  });
  it('notices a choice outside the active set', () => {
    const cheap = selectLoadout(paladin, { branch: 'cheap' });
    expect([branchDiverged(cheap), branchDiverged(applyPicks(cheap, { gun: 1 })), branchDiverged(applyPicks(cheap, { implant: 0 }))]).toEqual([false, false, true]);
  });
});

describe('files', () => {
  let schemas: Awaited<ReturnType<typeof loadFormatSchemas>>;
  beforeAll(async () => { schemas = await loadFormatSchemas(); });
  it('go out and come back with everything, and follow the schemas', () => {
    const library = { ...structuredClone(fixture.library), fits: { p: { ...paladin, folder: 'Incursion/TLA', relations: [{ id: 'r', kind: 'counters', target: { kind: 'fit', id: 'x', variant_id: 'y' } }] }, s: result('versions of main and variant count on their own') }, folder_info: { 'Incursion/TLA': { format: 'exfa/folder@1', name: 'TLA', order: 1 } } } as Library;
    const files = toFiles(library);
    expect(files.map(({ path }) => path)).toContain('Incursion/TLA/_folder.json');
    expect(files.find(({ path }) => path.endsWith('.p.exfa.json'))!.text).not.toContain('"folder"');
    same(fromFiles(files), { ...library, series: {} });
    expect(schemas.validateLibrary!(library), JSON.stringify(schemas.validateLibrary!.errors)).toBe(true);
    for (const item of [...fixture.steps, ...fixture.select]) if (!item.expected.error) expect(schemas.validateFitDocument!(item.expected), JSON.stringify(schemas.validateFitDocument!.errors)).toBe(true);
  });
});
