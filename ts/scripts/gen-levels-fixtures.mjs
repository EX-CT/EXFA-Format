// Writes fixtures/levels.json: cases for docs/levels.md that both implementations run. The inputs are written here, the
// expected results are what the TypeScript package returns; ts/test/levels.test.ts says what they have to mean.
// Run `npm run build` first. Objects are compared as canonical text (no null, [] or {} members).
import { writeFile } from 'node:fs/promises';
import {
  addAlternative, addVariant, applyPicks, currentPicks, defaultFit, findMistakes, listCollections, localized, moveFolder, picksFor, putLoadout, recordDigest, recordHistory,
  releaseVersion, removeOption, resolve, restoreVersion, selectLoadout, tagName,
} from '../dist/index.js';

const NOW = '2026-12-28T12:00:00.000Z';
const roll = (value) => ({ base_type_id: 1541, mutaplasmid_type_id: 52225, attributes: { 9: value } });
const core = (more = {}) => ({ ship: { type_id: 28659 }, modules: [], drones: [], fighters: [], implants: [], boosters: [], cargo: [], projected: [], fleet_buffs: [], environment: { effect_type_ids: [], system_security: null }, options: { factor_reload: false, spool: 1, rah: 'adapt' }, ...more });
const module = (type_id, slot, more = {}) => ({ type_id, slot, state: 'active', ...more });
const fit = (id, name, more = {}) => ({ format: 'exfa/fit@1', id, name, fit: core(), refs: { character_id: 'all5', damage_pattern_id: 'uniform', target_profile_id: 'none', scenario_ids: [] }, links: { booster_fit_ids: [], projected_fits: [] }, alternatives: [], branches: [], history: [], ...more });

const paladin = fit('p', 'Paladin DPS', {
  notes: 'Armor DPS', warning: 'Needs five reps', i18n: { zh: { name: '火力帕拉丁' }, 'zh-TW': { notes: '裝甲輸出' } }, main: { notes: 'Bastion on' },
  fit: core({
    modules: [module(3057, 'high', { charge_type_id: 12820, alt_id: 'gun', group: 1 }), module(3057, 'high', { charge_type_id: 12820, alt_id: 'gun', group: 1 }), module(35659, 'mid', { state: 'online', alt_id: 'cap' }), module(1541, 'low', { state: 'online' })],
    drones: [{ type_id: 2488, quantity: 5, active: 5, alt_id: 'drone' }], cargo: [{ type_id: 12820, quantity: 3, alt_id: 'ammo' }],
    implants: [33525, 3097], boosters: [{ type_id: 28674, side_effects: [1] }],
  }),
  alternatives: [
    { id: 'gun', options: [{ type_id: 3057, charge_type_id: 12820 }, { type_id: 3520, reason: 'upgrade' }, { type_id: 3057, charge_type_id: 12826, reason: 'situation', note: 'long range' }] },
    { id: 'cap', name: 'Capacitor', options: [{ type_id: 35659 }, { type_id: 2032, reason: 'budget' }] },
    { id: 'drone', options: [{ type_id: 2488, quantity: 5 }, { type_id: 2446, quantity: 2, reason: 'budget' }] },
    { id: 'ammo', options: [{ type_id: 12820, quantity: 3 }, { type_id: 12826 }] },
    { id: 'implant', list: 'implants', options: [{ type_id: 33525 }, { type_id: 33516, reason: 'budget' }] },
    { id: 'pill', list: 'boosters', options: [{ type_id: 28674, side_effects: [1] }, { type_id: 28670, reason: 'budget' }] },
    { id: 'unused', options: [{ type_id: 1 }, { type_id: 2 }] },
  ],
  branches: [{ id: 'cheap', name: 'Cheap', picks: { cap: 1, implant: 1 } }],
  versions: [{ id: 'v1', name: 'V1', at: NOW, notes: 'first', fit: core({ modules: [module(3057, 'high')] }), alternatives: [], branches: [] }],
  variants: [
    { id: 'navy', name: 'Navy Bastion', notes: 'More range', fit: core({ modules: [module(3520, 'high', { alt_id: 'x' })] }), alternatives: [{ id: 'x', options: [{ type_id: 3520 }, { type_id: 3057 }] }], branches: [{ id: 't2', name: 'T2', picks: { x: 1 } }], history: [],
      versions: [{ id: 'n1', name: 'V1', at: NOW, fit: core({ modules: [module(3057, 'high')] }), alternatives: [], branches: [] }] },
    { id: 'bare', name: 'Bare', fit: core(), alternatives: [], branches: [], history: [] },
  ],
});
const same = (doc) => structuredClone(doc);
const attempt = (run) => { try { return run(); } catch (error) { return { error: error.code }; } };

const select = [
  ['the main', {}], ['a variant', { variant: 'navy' }], ['a variant without versions', { variant: 'bare' }], ['a version of the main', { version: 'v1' }],
  ['a version of a variant', { variant: 'navy', version: 'n1' }], ['a set of choices', { branch: 'cheap' }], ['a set of choices of a variant', { variant: 'navy', branch: 't2' }],
  ['a set of choices, then one more', { branch: 'cheap', picks: { gun: 1 } }], ['every kind of item', { picks: { gun: 2, cap: 1, drone: 1, ammo: 1, implant: 1, pill: 1, unused: 1 } }],
  ['a position that does not exist', { picks: { cap: 7, nothing: 1 } }],
  ['a variant that is not there', { variant: 'x' }], ['a version that is not there', { version: 'n1' }], ['a set of choices that is not there', { variant: 'navy', branch: 'cheap' }],
].map(([name, options]) => ({ name, doc: paladin, options, expected: attempt(() => selectLoadout(paladin, options)) }));

const swapped = applyPicks(paladin, { gun: 2, cap: 1, drone: 1, ammo: 1, implant: 1, pill: 1 });
const byHand = same(swapped); byHand.fit.modules[2].type_id = 578;
const halfway = same(paladin); halfway.fit.modules[0].type_id = 3520;
const rolled = same(paladin); rolled.fit.modules[3] = module(47740, 'low', { state: 'online', alt_id: 'dc', mutation: roll(1.5) });
rolled.alternatives.push({ id: 'dc', options: [{ type_id: 1541 }, { type_id: 47740, mutation: roll(1.5) }, { type_id: 47740, mutation: roll(1.7) }] });
const rerolled = same(rolled); rerolled.fit.modules[3].mutation = roll(1.9);
const choices = [['as the author chose', paladin], ['everything switched', swapped], ['one item changed by hand', byHand], ['half of a linked place switched', halfway],
  ['an item with rolled values', rolled], ['a rolled item that is none of the options', rerolled], ['no alternatives', fit('n', 'None')]]
  .map(([name, doc]) => ({ name, doc, fit: defaultFit(doc), picks: currentPicks(doc), budget: picksFor(doc, 'budget'), digest: recordDigest(doc) }));

/** Steps as a program would do them; `variant` says on what. */
function play(start, steps) {
  let doc = same(start);
  for (const step of steps) {
    const view = selectLoadout(doc, { variant: step.variant });
    if (step.op === 'variant') doc = addVariant(doc, step.name, step.variant, step.id);
    else if (step.op === 'release') doc = putLoadout(doc, step.variant, releaseVersion(view, { ...step, now: new Date(step.now), id: step.id }));
    else if (step.op === 'restore') doc = putLoadout(doc, step.variant, restoreVersion(view, step.version, new Date(step.now), step.by));
    else if (step.op === 'edit') doc = putLoadout(doc, step.variant, recordHistory(view, { ...view, fit: { ...view.fit, ...step.fit } }, new Date(step.now)));
    else if (step.op === 'pick') doc = putLoadout(doc, step.variant, recordHistory(view, applyPicks(view, step.picks), new Date(step.now)));
    else if (step.op === 'alternative') doc = putLoadout(doc, step.variant, addAlternative(view, step.target, step.options, step.id));
    else if (step.op === 'remove_option') doc = putLoadout(doc, step.variant, removeOption(view, step.alternative, step.index));
  }
  return doc;
}
const small = fit('s', 'Small', { fit: core({ modules: [module(2032, 'mid', { state: 'online' }), module(2873, 'high', { charge_type_id: 21898, group: 1 }), module(2873, 'high', { charge_type_id: 21898, group: 1 })], drones: [{ type_id: 2488, quantity: 5, active: 5 }], implants: [33525] }) });
const steps = [
  ['a variant is a copy that goes its own way', small, [{ op: 'variant', name: 'Fast', id: 'a' }, { op: 'edit', variant: 'a', fit: { implants: [1] }, now: NOW }, { op: 'variant', name: 'Faster', id: 'b', variant: 'a' }, { op: 'edit', fit: { implants: [2] }, now: NOW }]],
  ['versions of main and variant count on their own', small, [{ op: 'release', id: '1', now: NOW }, { op: 'variant', name: 'Fast', id: 'a' }, { op: 'release', variant: 'a', id: '2', now: NOW, notes: 'done', by: 'Claude' }, { op: 'release', id: '3', now: NOW }, { op: 'release', id: '4', now: NOW, name: 'Final' }, { op: 'release', id: '5', now: NOW }]],
  ['going back to a version keeps the present fit', paladin, [{ op: 'restore', version: 'v1', now: NOW }, { op: 'restore', variant: 'navy', version: 'n1', now: NOW, by: 'Claude' }]],
  ['choosing leaves no history, a change after it does', paladin, [{ op: 'pick', picks: { cap: 1 }, now: NOW }, { op: 'edit', fit: { implants: [] }, now: NOW }]],
  ['alternatives for a module, linked ones, drones and implants', small, [{ op: 'alternative', target: { list: 'modules', index: 0 }, options: [35659], id: 'm' }, { op: 'alternative', target: { list: 'modules', index: 1 }, options: [{ type_id: 2881, reason: 'upgrade' }, 2881], id: 'g' }, { op: 'alternative', target: { list: 'drones', index: 0 }, options: [{ type_id: 2446, quantity: 2 }], id: 'd' }, { op: 'alternative', target: { list: 'implants', index: 0 }, options: [33516], id: 'i' }, { op: 'pick', picks: { m: 1, g: 1, d: 1, i: 1 }, now: NOW }, { op: 'alternative', target: { list: 'implants', index: 0 }, options: [33500], id: 'other' }]],
  ['taking the first option away', paladin, [{ op: 'remove_option', alternative: 'gun', index: 0 }]],
  ['taking an option away corrects the sets of choices', { ...same(paladin), branches: [{ id: 'q', name: 'Q', picks: { gun: 2, cap: 1 } }, { id: 'r', name: 'R', picks: { gun: 1 } }] }, [{ op: 'pick', picks: { gun: 1 }, now: NOW }, { op: 'remove_option', alternative: 'gun', index: 1 }]],
  ['one option left is no alternative', paladin, [{ op: 'pick', picks: { cap: 1, implant: 1 }, now: NOW }, { op: 'remove_option', alternative: 'cap', index: 0 }, { op: 'remove_option', alternative: 'implant', index: 1 }]],
].map(([name, doc, list]) => ({ name, doc, steps: list, expected: play(doc, list) }));

const empty = () => ({ format: 'exfa/library@1', folders: [], fits: {}, characters: {}, damage_patterns: {}, target_profiles: {}, scenarios: {}, fleets: {}, groups: {} });
const byId = (...items) => Object.fromEntries(items.map((item) => [item.id, item]));
const info = (more) => ({ format: 'exfa/folder@1', ...more });
const placed = {
  ...empty(), folders: ['Mining', 'Incursion/HQ'],
  fits: byId(fit('1', 'paladin', { folder: 'Incursion/TLA' }), fit('7', 'Zealot', { folder: 'Incursion/TLA', order: 1 }), fit('8', 'Absolution', { folder: 'Incursion/TLA', order: 2.5 }), fit('2', 'Nestor', { folder: 'incursion/tla' }), fit('3', 'Loose'), fit('4', 'In the collection', { folder: 'Incursion' }),
    fit('5', 'Deep', { folder: 'PvP/Frigates/Fast' }), fit('6', 'Level 4', { folder: 'PvE_ L4' })),
  groups: byId({ format: 'exfa/group@1', id: 'g', name: 'Gang', folder: 'PvP', actors: [], relations: [] }, { format: 'exfa/group@1', id: 'h', name: 'Wing', folder: 'PvP', order: -1, actors: [], relations: [] }),
  fleets: byId({ id: 'f', name: 'Fleet', folder: 'Incursion/TLA', members: [] }),
  folder_info: { 'Incursion/TLA': info({ order: 2, notes: 'TLA' }), 'Incursion/HQ': info({ order: 1 }), PvP: info({ name: 'Renamed since', order: 5 }), 'PvE_ L4': info({ name: 'PvE: L4' }), Transport: info({ notes: 'still empty' }) },
};
const places = [['nothing', empty()], ['everything', placed]].map(([name, library]) => ({ name, library, expected: listCollections(library) }));
const moves = [
  ['renaming a set', 'Incursion/TLA', 'Incursion/The Last Alliance'], ['renaming a collection moves its sets', 'incursion', 'Raids'], ['a set into another collection', 'Incursion/TLA', 'PvP/TLA'],
  ['onto one that exists: its description stays', 'Incursion/TLA', 'Incursion/HQ'], ['dissolving a set', 'Incursion/TLA', 'Incursion'], ['dissolving a collection', 'Incursion', ''],
  ['a collection with sets cannot become a set', 'Incursion', 'PvP/Incursion'], ['a deep folder may stay deep', 'PvP/Frigates', 'PvP/Small'], ['only another spelling', 'Mining', 'MINING'], ['nothing to move', 'Nope', 'Other'],
].map(([name, from, to]) => { const library = same(placed); return { name, from, to, expected: attempt(() => { moveFolder(library, from, to); return library; }) }; });

const target = { id: 't', name: 'T', target: { fit_id: 'p', variant_id: 'navy' }, params: {} };
const library = { ...empty(), fits: byId(paladin, fit('user', 'User', { links: { booster_fit_ids: [], projected_fits: [{ fit_id: 'p', variant_id: 'navy', amount: 1, distance_m: 0 }, { fit_id: 'p', variant_id: 'gone', amount: 1, distance_m: 0 }, { fit_id: 'p', amount: 2, distance_m: 0 }] } }),
  fit('shooter', 'Shooter', { refs: { character_id: 'all5', damage_pattern_id: 'uniform', target_profile_id: 'none', scenario_ids: ['t'] } }),
  fit('lost', 'Lost', { refs: { character_id: 'all5', damage_pattern_id: 'uniform', target_profile_id: 'none', scenario_ids: ['gone'] } })), scenarios: { t: target, gone: { ...same(target), id: 'gone', target: { fit_id: 'p', variant_id: 'gone' } } } };
const requests = [['p', {}], ['p', { variant: 'navy' }], ['p', { variant: 'navy', version: 'n1' }], ['p', { variant: 'navy', branch: 't2' }], ['p', { picks: { cap: 1 } }], ['p', { variant: 'gone' }], ['user', {}], ['shooter', {}], ['lost', {}]]
  .map(([id, options]) => ({ id, options, expected: attempt(() => resolve(library, id, options)) }));

const blank = fit('b', 'Blank', { notes: 'text', i18n: { zh: { name: '', notes: '说明' }, 'zh-CN': { name: null } } });
const texts = [['zh', paladin], ['zh-CN', blank], ['zh-CN', paladin], ['zh-TW', paladin], ['ZH', paladin], ['de', paladin], ['zh', small]].map(([language, record]) => {
  const { name, notes = '' } = localized(record, language);
  return { language, record, name, notes };
});

const tagged = { i18n: { zh: { tag_names: { armor: '装甲', shield: '' } }, 'zh-TW': { tag_names: { armor: '裝甲' } } } };
const tags = [[tagged, 'armor', 'zh'], [tagged, 'armor', 'zh-TW'], [tagged, 'armor', 'en'], [tagged, 'shield', 'zh'], [tagged, 'toString', 'zh'], [{}, 'armor', 'zh']]
  .map(([record, tag, language]) => ({ record, tag, language, name: tagName(record, tag, language) }));

/** Every mistake once, and things that are none. */
const wrong = same(paladin);
Object.assign(wrong, { id: 'wrong', name: ' ', language: 'cn', active_branch: 'nope', i18n: { 'zh-CN': {}, jp: {}, chinese: {}, 'en-': {} },
  branches: [{ id: 'q', name: 'Q', picks: { gun: 3, cap: 1, lost: 0 }, i18n: { cn: {} } }, { id: 'q', name: '', picks: {} }], variants: [same(paladin.variants[0]), same(paladin.variants[0])],
  versions: [paladin.versions[0], { ...same(paladin.versions[0]), name: '', alternatives: [{ id: 'one', options: [{ type_id: 1 }] }] }], ui: { language: 'x', i18n: { x: 1 } }, history: [{ at: NOW, fit: core(), i18n: { cn: {} } }],
  relations: [{ id: 'r', kind: 'supports', target: { kind: 'fit', id: 'gone' } }, { id: 'r', kind: 'supports', target: { kind: 'fit', id: 'p' }, i18n: { cn: { note: 'x' } } }],
  refs: { character_id: 'who', damage_pattern_id: 'sde:12', target_profile_id: 'uniform-50', scenario_ids: ['orbit-10k', 'nothing'] },
  links: { booster_fit_ids: ['gone', 'p'], projected_fits: [{ fit_id: 'p', variant_id: 'gone', amount: 1, distance_m: 0 }, { fit_id: 'gone', amount: 1, distance_m: 0 }] } });
wrong.alternatives.push({ id: 'gun', options: [{ type_id: 0, quantity: 0 }] });
Object.assign(wrong.fit, { ship: { type_id: 0 }, implants: [0], boosters: [{ type_id: 0 }], drones: [{ id: 'x', type_id: 2488, quantity: 5, active: 6 }], cargo: [{ id: 'x', type_id: 0, quantity: 0, alt_id: 'lost' }], fighters: [{ type_id: 23055, quantity: 0, active: true }] });
const sloppy = { ...empty(), fits: byId(paladin, wrong), folder_info: { A: info({ language: 'zh', i18n: { cn: { name: 'x' } } }) },
  damage_patterns: byId({ id: 'd', name: 'D', em: 1, thermal: 0, kinetic: 0, explosive: 0, i18n: { cn: {} } }),
  groups: byId({ format: 'exfa/group@1', id: 'g', name: '', i18n: { zh: { name: '队' } }, actors: [{ id: 'a', fit_id: 'p', count: 0, i18n: { cn: {} } }, { id: 'a', fit_id: 'gone' }, { id: 'b', fit_id: 'p', variant_id: 'navy', count: 2 }],
    relations: [{ id: 'r', kind: 'attack', source: 'z', targets: ['a', 'y'] }, { id: 'r', kind: 'attack', source: 'a', targets: ['b'] }] }) };
const mistakes = [['one reference that leads nowhere', library], ['everything wrong', sloppy], ['empty', empty()]].map(([name, item]) => ({ name, library: item, expected: findMistakes(item) }));

await writeFile(new URL('../../fixtures/levels.json', import.meta.url), JSON.stringify({ select, choices, steps, places, moves, library, requests, texts, tags, mistakes }, null, 1) + '\n');
console.log(`${select.length + choices.length + steps.length + places.length + moves.length + requests.length + texts.length + tags.length + mistakes.length} cases`);
