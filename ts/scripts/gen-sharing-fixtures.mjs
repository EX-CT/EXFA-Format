// Writes fixtures/sharing.json: cases for docs/sharing.md that both implementations run. The inputs are written here,
// the expected results are what the TypeScript package returns; ts/test/share.test.ts checks what they have to mean.
// Run `npm run build` first. Objects are compared as canonical text (no null, [] or {} members).
import { readFile, writeFile } from 'node:fs/promises';
import { checkPackage, digest, installPackage, loadoutKey, packageDigest, sharePackage } from '../dist/index.js';

const NOW = '2026-12-28T12:00:00.000Z', LATER = '2026-12-29T12:00:00.000Z';
const library = JSON.parse(await readFile(new URL('../../fixtures/library.json', import.meta.url), 'utf8'));
const empty = () => ({ format: 'exfa/library@1', folders: [], fits: {}, characters: {}, damage_patterns: {}, target_profiles: {}, scenarios: {}, fleets: {}, groups: {} });
const core = (more = {}) => ({ ship: { type_id: 587, mode_type_id: null }, modules: [], drones: [], fighters: [], implants: [], boosters: [], cargo: [], projected: [], fleet_buffs: [], environment: { effect_type_ids: [], system_security: null }, options: { factor_reload: false, spool: 1, rah: 'adapt' }, ...more });
const gun = (more = {}) => ({ type_id: 2873, slot: 'high', state: 'active', charge_type_id: 21898, ...more });
const fit = (id, name, more = {}) => ({ format: 'exfa/fit@1', id, name, fit: core({ modules: [gun()] }), refs: { character_id: 'all5', damage_pattern_id: 'uniform', target_profile_id: 'none', scenario_ids: [] }, links: { booster_fit_ids: [], projected_fits: [] }, alternatives: [], branches: [], history: [], ...more });
const version = (id, name) => ({ id, name, at: NOW, by: 'Real Name', notes: 'done', fit: core({ modules: [gun()] }), alternatives: [], branches: [], private_field: 'x' });
const refs = (more) => ({ character_id: 'all5', damage_pattern_id: 'uniform', target_profile_id: 'none', scenario_ids: [], ...more });
const byId = (...items) => Object.fromEntries(items.map((item) => [item.id, item]));
const all5 = { id: 'all5', name: 'All V', default_level: 5, levels: {}, builtin: true };
const pattern = (id, name, em = 1) => ({ id, name, em, thermal: 1, kinetic: 0, explosive: 0.5 });

const mine = {
  ...empty(), folders: ['Secret op'],
  fits: byId(
    fit('a', 'Rifter 裂谷', { notes: 'for friends', tags: ['pvp'], folder: 'Secret op', created: NOW, modified: NOW, ui: { ws: 'alts' }, private_field: 'x',
      history: [{ at: NOW, fit: core() }], sde: { build: 3857798, dataset_revision: 7 },
      refs: refs({ character_id: 'me', damage_pattern_id: 'guristas', scenario_ids: ['s1', 's2'] }),
      links: { booster_fit_ids: ['boss', 'gone'], projected_fits: [{ fit_id: 'gone', amount: 1, distance_m: null }] } }),
    fit('boss', 'Booster', { refs: refs({ character_id: 'me' }) }),
    fit('target', 'Target'), fit('other', 'Not shared'),
    fit('full', 'Full', { folder: 'Doctrine/TLA', order: 3, tags: ['armor'], language: 'en', warning: 'careful', i18n: { zh: { name: '完整', tag_names: { armor: '装甲' } } }, main: { notes: 'plain' }, relations: [{ id: 'r', kind: 'counters', target: { kind: 'fit', id: 'other' }, note: 'private' }],
      links: { booster_fit_ids: ['boss'], projected_fits: [{ fit_id: 'full', variant_id: 'navy', amount: 1, distance_m: null }, { fit_id: 'full', variant_id: 'gone', amount: 1, distance_m: null }] },
      fit: core({ modules: [gun({ alt_id: 'g' })], implants: [5] }), alternatives: [{ id: 'g', options: [{ type_id: 2873, charge_type_id: 21898 }, { type_id: 2881, reason: 'budget', note: 'cheap' }] }, { id: 'i', list: 'implants', options: [{ type_id: 5 }, { type_id: 6 }] }],
      versions: [version('v1', 'V1')], history: [{ at: NOW, fit: core() }],
      variants: [{ id: 'navy', name: 'Navy', notes: 'other bastion', fit: core({ modules: [gun(), gun()] }), alternatives: [], branches: [], history: [{ at: NOW, fit: core() }], versions: [version('n1', 'V1')], created: NOW, modified: NOW, private_field: 'x' }] })),
  folder_info: { Doctrine: { format: 'exfa/folder@1', notes: 'only with the whole collection' }, 'Doctrine/TLA': { format: 'exfa/folder@1', notes: 'for all', order: 2, language: 'en', i18n: { zh: { notes: '给所有人' } }, modified: NOW, private_field: 'x' }, 'Secret op': { format: 'exfa/folder@1', notes: 'Secret op' } },
  characters: byId(all5, { id: 'me', name: 'Real Name', i18n: { zh: { name: '真名' } }, default_level: 0, levels: { 3300: 5, 3301: 4 }, security_status: -1.5, alpha_clone: false, esi: { character_id: 90000001 } }),
  damage_patterns: byId({ ...pattern('guristas', 'Guristas'), i18n: { zh: { name: '古斯塔斯' } } }),
  scenarios: byId({ id: 's1', name: 'Against target', target: { fit_id: 'target' }, params: { distance_m: 1000 } }, { id: 's2', name: 'Broken', target: { fit_id: 'gone' }, params: {} }),
  groups: byId(
    { format: 'exfa/group@1', id: 'g', name: 'Gang', folder: 'Secret op', order: 7, notes: 'n', warning: 'needs three', language: 'en', i18n: { zh: { name: '小队' } }, tags: ['small'], actors: [{ id: 'x', fit_id: 'a', count: 3, label: 'Tackle', role: 'tackle', i18n: { zh: { label: '拦截', role: '抓人' } } }, { id: 'y', fit_id: 'target', side: 'hostile' }], relations: [{ id: 'r', kind: 'attack', source: 'x', targets: ['y'], notes: 'first', i18n: { zh: { notes: '先打' } } }] },
    { format: 'exfa/group@1', id: 'broken', name: 'Broken', actors: [{ id: 'x', fit_id: 'gone' }], relations: [] },
    { format: 'exfa/group@1', id: 'wing', name: 'Wing', folder: 'doctrine/tla', actors: [{ id: 'x', fit_id: 'full', variant_id: 'navy' }], relations: [] },
    { format: 'exfa/group@1', id: 'half', name: 'Half', actors: [{ id: 'x', fit_id: 'full', variant_id: 'gone' }], relations: [] }),
};
const attempt = (run) => { try { return run(); } catch (error) { return { error: error.code }; } };

const share = [
  { name: 'a fit without the character', root: { kind: 'fit', id: 'a' } },
  { name: 'a fit with the skills', root: { kind: 'fit', id: 'a' }, characters: 'skills' },
  { name: 'a group', root: { kind: 'group', id: 'g' } },
  { name: 'a group with a fit that is gone', root: { kind: 'group', id: 'broken' } },
  { name: 'something that does not exist', root: { kind: 'fit', id: 'nope' } },
  { name: 'a set', root: { kind: 'folder', id: 'Doctrine/TLA' } },
  { name: 'a collection, written differently', root: { kind: 'folder', id: ' doctrine/' } },
  { name: 'a place with nothing in it', root: { kind: 'folder', id: 'Doctrine/HQ' } },
  { name: 'a group with a variant that is gone', root: { kind: 'group', id: 'half' } },
].map((item) => ({ ...item, expected: attempt(() => { const value = sharePackage(mine, item.root, { characters: item.characters ?? 'none' }); return { package: value, digest: packageDigest(value) }; }) }));

const publish = (value, revision = 1, id = 'k3v9', site = 'https://site.example') => ({ ...structuredClone(value), publication: { id, revision, url: `${site}/fits/${id}`, package_url: `${site}/fits/${id}.exfa.json`, author: { name: 'Somebody' } } });
const good = share[0].expected.package, gang = share[2].expected.package, place = share[5].expected.package;
const nextPlace = () => { const next = publish(place, 2), { full } = next.library.fits; full.variants[0].fit.implants = [9]; full.versions.push({ ...version('v2', 'V2'), by: undefined, private_field: undefined }); full.variants.push({ ...structuredClone(full.variants[0]), id: 'new', name: 'New' }); next.library.folder_info['Doctrine/TLA'].notes = 'changed'; full.order = 9; return JSON.parse(JSON.stringify(next)); };
const second = (value) => { const next = publish(value, 2); next.library.fits.a.fit.modules.push(gun({ type_id: 2881 })); next.library.fits.a.tags = ['cheap']; return next; };
const pkg = (more = {}) => ({ format: 'exfa/package@1', root: { kind: 'fit', id: 'a' }, library: { ...empty(), fits: byId(fit('a', 'A')) }, ...more });
const changed = (path, value, from = pkg()) => {
  const result = structuredClone(from), keys = path.split('/').map((key) => key.replace('\u0001', '/'));
  let at = result;
  for (const key of keys.slice(0, -1)) at = at[key];
  if (value === undefined) delete at[keys.at(-1)]; else Object.defineProperty(at, keys.at(-1), { value, enumerable: true, configurable: true, writable: true });
  return result;
};
let deep = {}; for (let i = 0; i < 40; i++) deep = { deep };
const many = (count, value) => Array.from({ length: count }, () => value);

const check = [
  ['a shared package', good], ['a published group', publish(gang)], ['not an object', 5], ['a fit document', fit('a', 'A')],
  ['a later version', changed('format', 'exfa/package@2')], ['no root', changed('root', undefined)],
  ['a root that is not there', changed('root/id', 'b')], ['a group root without groups', changed('root/kind', 'group')],
  ['a name that is a number', changed('library/fits/a/name', 7)], ['a name that is too long', changed('library/fits/a/name', '配'.repeat(201))],
  ['the longest name', changed('library/fits/a/name', '😀'.repeat(200))],
  ['a dangerous id', changed('library/fits/__proto__', fit('__proto__', 'X'))], ['an empty id', changed('library/fits/a/fit/modules/0/id', '')],
  ['an id with a line break', changed('library/fits/a/refs/character_id', 'a\nb')],
  ['an id that does not match its key', changed('library/fits/a/id', 'b')],
  ['a type id with a fraction', changed('library/fits/a/fit/ship/type_id', 587.5)], ['a negative type id', changed('library/fits/a/fit/ship/type_id', -1)],
  ['a type id as text', changed('library/fits/a/fit/modules/0/type_id', '2873')], ['a type id that is too large', changed('library/fits/a/fit/ship/type_id', 1e300)],
  ['an unknown slot', changed('library/fits/a/fit/modules/0/slot', 'wing')], ['no slot', changed('library/fits/a/fit/modules/0/slot', undefined)],
  ['modules as an object', changed('library/fits/a/fit/modules', {})], ['too many modules', changed('library/fits/a/fit/modules', many(201, gun()))],
  ['a booster fit that is not there', changed('library/fits/a/links/booster_fit_ids', ['x'])],
  ['a projected fit that is not there', changed('library/fits/a/links/projected_fits', [{ fit_id: 'x', amount: 1, distance_m: null }])],
  ['a scenario that is not there', changed('library/fits/a/refs/scenario_ids', ['x'])],
  ['a scenario without a target', changed('library/scenarios', byId({ id: 's', name: 'S', target: {}, params: {} }))],
  ['a skill at level 6', changed('library/characters', byId({ id: 'c', name: 'C', default_level: 0, levels: { 3300: 6 } }))],
  ['an actor without a fit', changed('library/groups/g/actors/0/fit_id', 'x', gang)], ['nesting without end', changed('library/fits/a/fit/deep', deep)],
  ['a script as the address', changed('publication/url', 'javascript:alert(1)', publish(good))], ['an address without encryption', changed('publication/package_url', 'http://site.example/x', publish(good))],
  ['an address with a login', changed('publication/url', 'https://site.example@evil.example/', publish(good))],
  ['revision 0', changed('publication/revision', 0, publish(good))], ['unknown fields', changed('library/fits/a/fit/modules/0/new_field', { a: 1 })],
  ['a shared set', place], ['a place that is not there', changed('root/id', 'Doctrine/Other', place)],
  ['an actor with a variant that is not there', changed('library/groups/wing/actors/0/variant_id', 'x', place)],
  ['a projected variant that is not there', changed('library/fits/full/links/projected_fits/0/variant_id', 'x', place)],
  ['a scenario against a variant that is not there', changed('library/scenarios', byId({ id: 's', name: 'S', target: { fit_id: 'full', variant_id: 'x' }, params: {} }), place)],
  ['a variant without a fit', changed('library/fits/full/variants/0/fit', undefined, place)], ['a version with a bad module', changed('library/fits/full/versions/0/fit/modules/0/type_id', 'x', place)],
  ['too many variants', changed('library/fits/full/variants', many(51, place.library.fits.full.variants[0]), place)], ['an option without a type', changed('library/fits/full/alternatives/0/options/1', {}, place)],
  ['a description that is a number', changed('library/folder_info/Doctrine~TLA'.replace('~', '\u0001'), 5, place)], ['a translation that is no text', changed('library/fits/full/i18n/zh/name', 5, place)],
  ['a translated role that is no text', changed('library/groups/g/actors/0/i18n/zh/role', 5, gang)], ['a tag name that is no text', changed('library/fits/full/i18n/zh/tag_names/armor', 5, place)],
  ['an order that is no number', changed('library/fits/full/order', 'first', place)],
  ['many problems', changed('library/fits/a/fit/modules', many(100, {}))],
].map(([name, value]) => ({ name, value, problems: checkPackage(value) }));

// Each step installs a package or changes the library the way a user would.
const set = (id, values, kind = 'fits') => ({ set: { kind, id, values } });
const own = () => ({ ...empty(), characters: byId(all5, { id: 'pilot', name: 'Pilot', default_level: 3, levels: {} }) });
const install = [
  { name: 'a new publication', library: own(), steps: [{ install: publish(good) }] },
  { name: 'the same revision twice', library: own(), steps: [{ install: publish(good) }, { install: publish(good) }] },
  { name: 'the next revision', library: own(), steps: [{ install: publish(good) }, set('n1', { folder: 'Mine', tags: ['mine'], refs: 'pilot' }), { install: second(good) }] },
  { name: 'the next revision after a change of my own', library: own(), steps: [{ install: publish(good) }, set('n1', { name: 'My Rifter' }), { install: second(good) }, { install: second(good) }] },
  { name: 'an id that is already mine', library: { ...own(), fits: byId(fit('a', 'My own fit')) }, steps: [{ install: publish(good) }] },
  { name: 'the same publication id on two sites', library: own(), steps: [{ install: publish(good) }, { install: publish(good, 1, 'k3v9', 'https://other.example') }] },
  { name: 'the same site written differently', library: own(), steps: [{ install: publish(good) }, { install: publish(good, 1, 'k3v9', 'https://SITE.example:443') }] },
  { name: 'a group, then its next revision', library: own(), steps: [{ install: publish(gang) }, { install: second(gang) }] },
  { name: 'a group after I changed one of its ships', library: own(), steps: [{ install: publish(gang) }, set('n1', { name: 'My Rifter' }), { install: publish(gang) }, { install: second(gang) }, { install: second(gang) }] },
  { name: 'a group after I deleted one of its ships', library: own(), steps: [{ install: publish(gang) }, { remove: { kind: 'fits', id: 'n3' } }, { install: publish(gang) }] },
  { name: 'a file from a friend, twice', library: own(), steps: [{ install: good }, { install: good }] },
  { name: 'a file from a friend after my change', library: own(), steps: [{ install: good }, set('boss', { name: 'Better booster' }), { install: good }] },
  { name: 'a pattern I already have', library: { ...own(), damage_patterns: byId(pattern('p', 'Guristas')) }, steps: [{ install: publish(good) }] },
  { name: 'a pattern with the same id as mine', library: { ...own(), damage_patterns: byId(pattern('guristas', 'Guristas', 0.25)) }, steps: [{ install: publish(good) }] },
  { name: 'a character that claims to be built in', library: own(), steps: [{ install: changed('library/characters', byId({ ...all5, id: 'all5', default_level: 1 }), publish(good)) }] },
  { name: 'a published set', library: own(), steps: [{ install: publish(place) }, { install: publish(place) }] },
  { name: 'the next revision of a set I arranged my way', library: own(), steps: [{ install: publish(place) }, set('n2', { folder: 'Mine/Here', relations: [{ id: 'q', kind: 'supports', target: { kind: 'fit', id: 'n1' } }] }), { install: nextPlace() }] },
  { name: 'choosing an alternative is not a change', library: own(), steps: [{ install: publish(place) }, set('n2', { fit: core({ modules: [gun({ type_id: 2881, alt_id: 'g' })], implants: [6] }) }), { install: nextPlace() }] },
  { name: 'a changed variant is a changed fit', library: own(), steps: [{ install: publish(place) }, set('n2', { variants: [{ ...place.library.fits.full.variants[0], notes: 'mine' }] }), { install: nextPlace() }] },
  { name: 'a set into a place that has a description', library: { ...own(), folder_info: { 'doctrine/TLA': { format: 'exfa/folder@1', notes: 'mine' } } }, steps: [{ install: place }] },
  { name: 'a place in an order nobody asked for', library: own(), steps: [{ install: changed('library/fits/a/order', 4) }] },
  { name: 'a translated name is content', library: own(), steps: [{ install: publish(gang) }, set('n4', { i18n: { zh: { name: '我的小队' } } }, 'groups'), { install: publish(gang, 2) }] },
  { name: 'relations of others are not taken over', library: own(), steps: [{ install: changed('library/fits/a/relations', [{ id: 'r', kind: 'related', target: { kind: 'fit', id: 'x' } }]) }] },
  { name: 'a package with problems changes nothing', library: own(), steps: [{ install: changed('root/id', 'nope', publish(good)) }] },
].map((item) => {
  const state = structuredClone(item.library), results = [];
  let next = 0;
  item.steps.forEach((step, index) => {
    if (step.remove) delete state[step.remove.kind][step.remove.id];
    else if (step.set) {
      const { refs: character, ...values } = step.set.values, record = state[step.set.kind][step.set.id];
      Object.assign(record, values);
      if (character) record.refs.character_id = character;
    } else results.push(attempt(() => installPackage(state, structuredClone(step.install), { now: new Date(index ? LATER : NOW), newId: () => `n${++next}` })));
  });
  return { ...item, results, expected: state };
});

const loadout = [
  ['order, ammunition, states and cargo do not matter', core({ modules: [gun(), gun({ type_id: 100, slot: 'low' })] }), core({ modules: [gun({ type_id: 100, slot: 'low', state: 'offline' }), gun({ charge_type_id: 5, id: 'z' })], cargo: [{ type_id: 1, quantity: 9 }], implants: [3] }), true],
  ['one gun more matters', core({ modules: [gun()] }), core({ modules: [gun(), gun()] }), false],
  ['drones count together', core({ drones: [{ type_id: 7, quantity: 5, active: 5 }] }), core({ drones: [{ type_id: 7, quantity: 2, active: 0 }, { type_id: 7, quantity: 3, active: 0 }] }), true],
  ['rolled values do not matter', core({ modules: [gun({ mutation: { base_type_id: 1, mutaplasmid_type_id: 2, attributes: { 50: 1.5 } } })] }), core({ modules: [gun({ mutation: { base_type_id: 1, mutaplasmid_type_id: 2, attributes: {} } })] }), true],
  ['the mutaplasmid matters', core({ modules: [gun({ mutation: { base_type_id: 1, mutaplasmid_type_id: 2, attributes: {} } })] }), core({ modules: [gun({ mutation: { base_type_id: 1, mutaplasmid_type_id: 3, attributes: {} } })] }), false],
].map(([name, a, b, same]) => ({ name, a, b, same, key: loadoutKey(a) }));

const numbers = [0, -0, 1, -1.5, 0.1, 1e-6, 1e-7, 1.5e-9, 123456789012, 1e20, 1e21, 1.7976931348623157e308, 5e-324, 0.30000000000000004, 100.25, 9007199254740991];
// Any double: 300 bit patterns from a fixed sequence.
const bits = new DataView(new ArrayBuffer(8));
let seed = 1;
const random = Array.from({ length: 300 }, () => {
  for (const at of [0, 4]) bits.setUint32(at, seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  return bits.getFloat64(0);
}).filter(Number.isFinite);
const digests = [
  { b: [1, null, {}, []], a: { x: null, y: [], z: {} }, ä: 'ä', '\ud83d\ude00': '"\\/\u0007\n', 'ﬁ': true }, numbers, random, {}, [], library,
].map((value) => ({ value, digest: digest(value) }));

const path = new URL('../../fixtures/sharing.json', import.meta.url);
await writeFile(path, JSON.stringify({ now: NOW, later: LATER, library: mine, share, check, install, loadout, digests }, null, 1) + '\n');
console.log(`${share.length + check.length + install.length + loadout.length + digests.length} cases`);
