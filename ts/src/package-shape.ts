/** What `checkPackage` accepts (docs/sharing.md §7). `rust/src/package-shape.json` is the same table; a test compares them.
 *  A trailing `?` marks a field that may be missing or null. `records` are maps whose keys are the ids of their values. */
export type Shape =
  | 'id' | 'int' | 'num' | 'bool' | 'object' | 'any'
  | { text: number } | { level: number } | { enum: string[] }
  | { list: [Shape, number] } | { map: [Shape, number] } | { records: [Shape, number] }
  | { fields: Record<string, Shape> };

// Sorted, so that both implementations report problems in the same order.
const fields = (value: Record<string, Shape>): Shape => ({ fields: Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) });
const list = (shape: Shape, most: number): Shape => ({ list: [shape, most] });
const records = (shape: Shape, most: number): Shape => ({ records: [shape, most] });
const STATE: Shape = { enum: ['offline', 'online', 'active', 'overheated'] };
const RESIST_MODE: Shape = { enum: ['auto', 'shield', 'armor', 'hull', 'weighted_average'] };
const NAME: Shape = { text: 200 }, NOTES: Shape = { text: 20000 }, SHORT: Shape = { text: 64 };
const I18N: Shape = { map: [fields({ 'name?': NAME, 'notes?': NOTES, 'warning?': NOTES, 'note?': NOTES, 'label?': NAME, 'role?': NAME, 'tag_names?': { map: [NAME, 64] } }), 20] };
const FOLDER: Shape = { text: 400 };
const mutation = fields({ base_type_id: 'int', mutaplasmid_type_id: 'int', attributes: { map: ['num', 100] } });
const damage = { em: 'num', thermal: 'num', kinetic: 'num', explosive: 'num' } as const;
const ranges = { 'signature_radius?': 'num', 'max_velocity?': 'num', 'radius?': 'num', 'hp?': 'num' } as const;

const FIT = fields({
  ship: fields({ type_id: 'int', 'mode_type_id?': 'int' }),
  modules: list(fields({
    'id?': 'id', type_id: 'int', slot: { enum: ['high', 'mid', 'low', 'rig', 'subsystem', 'service'] }, state: STATE,
    'charge_type_id?': 'int', 'mutation?': mutation, 'spool?': 'num', 'group?': 'int', 'alt_id?': 'id',
  }), 200),
  drones: list(fields({ 'id?': 'id', type_id: 'int', quantity: 'int', active: 'int', 'mutation?': mutation, 'alt_id?': 'id' }), 500),
  fighters: list(fields({ 'id?': 'id', type_id: 'int', quantity: 'int', active: 'bool', 'abilities?': list('int', 20), 'alt_id?': 'id' }), 500),
  implants: list('int', 500),
  boosters: list(fields({ type_id: 'int', 'side_effects?': list('int', 20) }), 500),
  cargo: list(fields({ 'id?': 'id', type_id: 'int', quantity: 'int', 'alt_id?': 'id' }), 500),
  projected: list(fields({
    kind: { enum: ['module', 'drone', 'fighter'] }, type_id: 'int', 'state?': STATE, 'charge_type_id?': 'int',
    'quantity?': 'int', amount: 'num', 'distance_m?': 'num',
  }), 500),
  fleet_buffs: list(fields({ buff_id: 'int', value: 'num' }), 100),
  environment: fields({ effect_type_ids: list('int', 50), 'system_security?': { enum: ['hisec', 'lowsec', 'nullsec', 'wspace'] } }),
  'overrides?': list(fields({ type_id: 'int', attribute_id: 'int', value: 'num' }), 500),
  options: fields({ factor_reload: 'bool', spool: 'num', rah: { enum: ['adapt', 'disable'] } }),
});

const ORIGIN = fields({
  publication: 'id', revision: 'int', record: 'id', 'url?': { text: 2048 }, 'package_url?': { text: 2048 }, digest: { text: 80 },
});

const ALTERNATIVES = list(fields({
  id: 'id', 'list?': { enum: ['implants', 'boosters'] }, 'name?': NAME, 'note?': NOTES, 'i18n?': I18N,
  options: list(fields({
    type_id: 'int', 'charge_type_id?': 'int', 'quantity?': 'int', 'state?': STATE, 'mutation?': mutation, 'side_effects?': list('int', 20), 'reason?': SHORT, 'note?': NOTES, 'i18n?': I18N,
  }), 100),
}), 200);
const BRANCHES = list(fields({ id: 'id', name: NAME, 'note?': NOTES, 'i18n?': I18N, picks: { map: ['int', 200] } }), 50);
const VERSIONS = list(fields({ id: 'id', name: NAME, at: SHORT, 'notes?': NOTES, 'i18n?': I18N, fit: FIT, 'alternatives?': ALTERNATIVES, 'branches?': BRANCHES }), 100);

const FIT_DOCUMENT = fields({
  format: { enum: ['exfa/fit@1'] }, id: 'id', name: NAME, 'notes?': NOTES, 'warning?': NOTES, 'language?': SHORT, 'i18n?': I18N, 'tags?': list(SHORT, 64), 'folder?': FOLDER, 'order?': 'num',
  'main?': fields({ 'name?': NAME, 'notes?': NOTES, 'warning?': NOTES, 'i18n?': I18N }),
  'sde?': fields({ build: 'int', 'dataset_revision?': 'int' }),
  fit: FIT,
  refs: fields({ character_id: 'id', damage_pattern_id: 'id', target_profile_id: 'id', 'scenario_ids?': list('id', 200) }),
  links: fields({
    'booster_fit_ids?': list('id', 200), 'projected_fits?': list(fields({ fit_id: 'id', 'variant_id?': 'id', amount: 'num', 'distance_m?': 'num' }), 200),
  }),
  'alternatives?': ALTERNATIVES, 'branches?': BRANCHES, 'versions?': VERSIONS,
  'variants?': list(fields({
    id: 'id', name: NAME, 'notes?': NOTES, 'warning?': NOTES, 'i18n?': I18N, fit: FIT, 'alternatives?': ALTERNATIVES, 'branches?': BRANCHES,
    'active_branch?': 'id', 'versions?': VERSIONS,
  }), 50),
  'active_branch?': 'id', 'history?': list(fields({ at: SHORT, fit: 'object', 'note?': NOTES }), 50), 'origin?': ORIGIN,
});

const GROUP = fields({
  format: { enum: ['exfa/group@1'] }, id: 'id', name: NAME, 'notes?': NOTES, 'warning?': NOTES, 'language?': SHORT, 'i18n?': I18N, 'tags?': list(SHORT, 64), 'folder?': FOLDER, 'order?': 'num',
  actors: list(fields({
    id: 'id', fit_id: 'id', 'variant_id?': 'id', 'label?': NAME, 'role?': NAME, 'side?': { enum: ['friendly', 'hostile'] }, 'count?': 'num', 'i18n?': I18N,
  }), 200),
  relations: list(fields({
    id: 'id', kind: { enum: ['project', 'command', 'attack'] }, source: 'id', targets: list('id', 200), 'source_item_ids?': list('id', 500),
    'amount?': 'num', 'distance_m?': 'num', 'enabled?': 'bool', 'area?': 'bool', 'params?': 'object', 'settings?': 'object',
    'resist_mode?': RESIST_MODE, 'notes?': NOTES, 'i18n?': I18N,
  }), 1000),
  'origin?': ORIGIN,
});

export const PACKAGE_SHAPE: Shape = fields({
  root: fields({ kind: { enum: ['fit', 'group', 'folder'] }, id: 'id' }),
  library: fields({
    fits: records(FIT_DOCUMENT, 200),
    'groups?': records(GROUP, 20),
    'characters?': records(fields({
      id: 'id', name: NAME, default_level: { level: 5 }, levels: { map: [{ level: 5 }, 2000] }, 'security_status?': 'num',
      'alpha_clone?': 'bool', 'builtin?': 'bool', 'i18n?': I18N,
    }), 200),
    'damage_patterns?': records(fields({ id: 'id', name: NAME, ...damage, 'builtin?': 'bool', 'i18n?': I18N }), 200),
    'target_profiles?': records(fields({ id: 'id', name: NAME, ...damage, ...ranges, 'builtin?': 'bool', 'i18n?': I18N }), 200),
    'scenarios?': records(fields({
      id: 'id', name: NAME, 'builtin?': 'bool', 'i18n?': I18N,
      target: fields({ 'profile_id?': 'id', 'fit_id?': 'id', 'variant_id?': 'id', 'profile?': 'object', 'resist_mode?': RESIST_MODE }),
      params: 'object', 'settings?': 'object',
    }), 200),
    'folder_info?': { map: [fields({ format: { enum: ['exfa/folder@1'] }, 'name?': NAME, 'notes?': NOTES, 'order?': 'num', 'language?': SHORT, 'i18n?': I18N }), 200] },
  }),
  'publication?': fields({
    id: 'id', revision: 'int', 'url?': { text: 2048 }, 'package_url?': { text: 2048 }, 'author?': fields({ name: NAME }),
    'license?': SHORT, 'published_at?': SHORT,
  }),
});
