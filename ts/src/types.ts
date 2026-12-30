export type Slot = 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'service';
export type ModState = 'offline' | 'online' | 'active' | 'overheated';
export type Security = 'hisec' | 'lowsec' | 'nullsec' | 'wspace';
export type JsonObject = Record<string, unknown>;

export interface SdeRef extends JsonObject { build: number; dataset_revision?: number | null }
export interface Mutation extends JsonObject { base_type_id: number; mutaplasmid_type_id: number; attributes: Record<string, number> }
export interface FitModule extends JsonObject {
  id?: string; type_id: number; slot: Slot; state: ModState; charge_type_id?: number | null; mutation?: Mutation | null;
  spool?: number | null; group?: number | null; alt_id?: string | null;
}
export interface FitDrone extends JsonObject { id?: string; type_id: number; quantity: number; active: number; mutation?: Mutation | null; alt_id?: string | null }
export interface FitFighter extends JsonObject { id?: string; type_id: number; quantity: number; active: boolean; abilities?: number[] | null; alt_id?: string | null }
export interface FitCargo extends JsonObject { id?: string; type_id: number; quantity: number; alt_id?: string | null }
export type ProjectedItem =
  | ({ kind: 'module'; type_id: number; state?: ModState; charge_type_id?: number | null; amount: number; distance_m: number | null } & JsonObject)
  | ({ kind: 'drone' | 'fighter'; type_id: number; quantity?: number; amount: number; distance_m: number | null } & JsonObject);
export interface Fit {
  ship: { type_id: number; mode_type_id?: number | null; [key: string]: unknown };
  modules: FitModule[];
  drones: FitDrone[];
  fighters: FitFighter[];
  implants: number[];
  boosters: { type_id: number; side_effects?: number[]; [key: string]: unknown }[];
  cargo: FitCargo[];
  projected: ProjectedItem[];
  fleet_buffs: { buff_id: number; value: number; [key: string]: unknown }[];
  environment: { effect_type_ids: number[]; system_security: Security | null; [key: string]: unknown };
  overrides?: { type_id: number; attribute_id: number; value: number; [key: string]: unknown }[];
  options: { factor_reload: boolean; spool: number; rah: 'adapt' | 'disable'; [key: string]: unknown };
  [key: string]: unknown;
}

/** The author's texts in other languages, by BCP 47 tag (docs/levels.md §6). */
export type Translations = Record<string, {
  name?: string; notes?: string; warning?: string; note?: string; label?: string; role?: string;
  /** What the tags of the record are called: tag -> name. */
  tag_names?: Record<string, string>; [key: string]: unknown;
}>;
/** Why one would switch to an option. Other words are kept and shown as they are. */
export type AlternativeReason = 'budget' | 'skills' | 'upgrade' | 'situation' | (string & {});
/** What an option leaves out is as in the first option; `mutation` and `side_effects` are not. */
export interface AlternativeOption extends JsonObject {
  type_id: number; charge_type_id?: number | null; quantity?: number | null; state?: ModState; mutation?: Mutation | null; side_effects?: number[];
  reason?: AlternativeReason; note?: string; i18n?: Translations;
}
/** A place in the fit where one of several items can be; the first option is the author's choice (docs/levels.md §4).
 *  Items refer to it by `alt_id`; implants and boosters cannot, `list` says that one of them is meant. */
export interface Alternative extends JsonObject {
  id: string; options: AlternativeOption[]; list?: 'implants' | 'boosters'; name?: string; note?: string; i18n?: Translations;
}
/** A named set of choices: alternative id -> position of the option. */
export interface Branch extends JsonObject { id: string; name: string; note?: string; i18n?: Translations; picks: Record<string, number> }
/** The fit before a round of changes: when they began and who made them (absent: the user). Newest last. */
export interface HistoryEntry extends JsonObject { at: string; by?: string; fit: Fit; note?: string; i18n?: Translations }

/** Where an installed fit or group came from (docs/sharing.md §5). */
export interface Origin extends JsonObject {
  publication: string; revision: number;
  record: string;             // its id inside the package
  url?: string; package_url?: string;
  digest: string;             // recordDigest right after the installation
}
/** A finished state of a main or variant, kept until the user deletes it. Oldest first. */
export interface Version extends JsonObject {
  id: string; name: string; at: string; by?: string; notes?: string; i18n?: Translations;
  fit: Fit; alternatives: Alternative[]; branches: Branch[];
}
/** What the main of a fit is called and what there is to say about it. */
export interface MainInfo extends JsonObject { name?: string; notes?: string; warning?: string; i18n?: Translations }
/** Another complete fit for the same purpose (docs/levels.md §2). It shares `refs` and `links` with the main. */
export interface Variant extends JsonObject {
  id: string; name: string; notes?: string; warning?: string; i18n?: Translations; created?: string; modified?: string;
  fit: Fit; alternatives: Alternative[]; branches: Branch[]; active_branch?: string | null;
  versions?: Version[]; history: HistoryEntry[];
}
/** `counters`: made to beat the target; `supports`: flies with it; `replaces`: used in its place; `related`: anything
 *  else. Other words are kept and shown as they are. */
export type FitRelationKind = 'counters' | 'supports' | 'replaces' | 'related' | (string & {});
export interface FitRelation extends JsonObject {
  id: string; kind: FitRelationKind;
  target: { kind: 'fit' | 'group'; id: string; variant_id?: string; [key: string]: unknown };
  note?: string; i18n?: Translations;
}
/** Describes a collection (`Incursion`) or a set in it (`Incursion/TLA`); the folder is its key in `folder_info`. */
export interface FolderInfo extends JsonObject {
  format: 'exfa/folder@1'; name?: string; notes?: string; order?: number; language?: string; i18n?: Translations; created?: string; modified?: string;
}
/** `fit`, `alternatives`, `branches`, `history` and `versions` are the main; `variants` have their own (docs/levels.md). */
export interface FitDocument extends JsonObject {
  format: 'exfa/fit@1';
  id: string;
  name: string;
  notes?: string;
  warning?: string;
  i18n?: Translations;
  /** The language of the texts that are not in `i18n`, in the whole document. Since 1.7, like `order`. */
  language?: string;
  tags?: string[];
  folder?: string;
  /** Its place in the folder: lower ones come first, without it the name decides. */
  order?: number;
  created?: string;
  modified?: string;
  sde?: SdeRef;
  fit: Fit;
  refs: { character_id: string; damage_pattern_id: string; target_profile_id: string; scenario_ids: string[]; [key: string]: unknown };
  links: { booster_fit_ids: string[]; projected_fits: { fit_id: string; variant_id?: string; amount: number; distance_m: number | null; [key: string]: unknown }[]; [key: string]: unknown };
  alternatives: Alternative[];
  branches: Branch[];
  active_branch?: string | null;
  history: HistoryEntry[];
  /** Since 1.6, like the three below. */
  versions?: Version[];
  main?: MainInfo;
  variants?: Variant[];
  relations?: FitRelation[];
  origin?: Origin;
  ui?: Record<string, unknown>;
}

export interface Character extends JsonObject {
  id: string; name: string; i18n?: Translations; default_level: number; levels: Record<string, number>;
  security_status?: number | null; alpha_clone?: boolean; builtin?: boolean; esi?: Record<string, unknown>;
}
export interface DamagePattern extends JsonObject { id: string; name: string; i18n?: Translations; em: number; thermal: number; kinetic: number; explosive: number; builtin?: boolean }
export interface TargetProfile extends JsonObject {
  id: string; name: string; i18n?: Translations; em: number; thermal: number; kinetic: number; explosive: number;
  signature_radius?: number | null; max_velocity?: number | null; radius?: number | null; hp?: number | null; builtin?: boolean;
}
export type ScenarioTarget =
  | { profile_id: string; [key: string]: unknown }
  | { fit_id: string; variant_id?: string; resist_mode?: 'auto' | 'shield' | 'armor' | 'hull' | 'weighted_average'; [key: string]: unknown }
  | { profile: Omit<TargetProfile, 'id' | 'name' | 'builtin'>; [key: string]: unknown };
export interface Scenario extends JsonObject {
  id: string; name: string; i18n?: Translations; builtin?: boolean; target: ScenarioTarget;
  params: {
    distance_m?: number | null; time_s?: number | null; tgt_speed_mps?: number | null; tgt_speed_pct?: number | null;
    tgt_sig_m?: number | null; atk_speed_mps?: number | null; atk_speed_pct?: number | null;
    atk_angle_deg?: number | null; tgt_angle_deg?: number | null; [key: string]: unknown;
  };
  settings?: {
    ignore_resists?: boolean; apply_projected?: boolean; ignore_lock_range?: boolean; ignore_drone_control_range?: boolean;
    mobile_drone_mode?: 'auto' | 'follow_attacker' | 'follow_target'; [key: string]: unknown;
  };
}
export interface Fleet extends JsonObject {
  id: string; name: string; folder?: string; notes?: string; i18n?: Translations;
  members: { fit_id: string; role: 'command' | 'member'; [key: string]: unknown }[];
}
/** `project`: items act on the target; `command`: fleet boosts; `attack`: weapons fire at the target. */
export type GroupRelationKind = 'project' | 'command' | 'attack';
export type GroupSide = 'friendly' | 'hostile';
export interface GroupActor extends JsonObject {
  id: string; fit_id: string; variant_id?: string; label?: string; role?: string; i18n?: Translations;
  side?: GroupSide;           // default 'friendly'
  count?: number;             // identical ships, default 1
}
export interface GroupRelation extends JsonObject {
  id: string; kind: GroupRelationKind;
  source: string;             // actor id
  targets: string[];          // actor ids
  source_item_ids?: string[]; // ids of modules/drones/fighters inside the source fit document
  amount?: number;            // source ships per target ship; default: every ship of the source actor
  distance_m?: number | null; enabled?: boolean; notes?: string; i18n?: Translations;
  area?: boolean;             // project: the items hit every target at once (burst projectors, smartbombs)
  // attack only: engine damage-scenario inputs
  params?: JsonObject; settings?: JsonObject; resist_mode?: string;
}
export interface Group extends JsonObject {
  format: 'exfa/group@1'; id: string; name: string;
  folder?: string; order?: number; notes?: string; warning?: string; language?: string; i18n?: Translations; tags?: string[];
  created?: string; modified?: string; origin?: Origin;
  actors: GroupActor[]; relations: GroupRelation[];
}
/** A fit of a series. `from` is the member it was made from; a member without it is a starting point. */
export interface SeriesMember extends JsonObject { fit_id: string; from?: string; note?: string }
/** `counters`: made to beat the target; `supports`: flies with it; `replaces`: used in its place; `related`: anything
 *  else. Other words are kept and shown as they are. */
export type SeriesRelationKind = 'counters' | 'supports' | 'replaces' | 'related' | (string & {});
export interface SeriesRelation extends JsonObject {
  id: string; kind: SeriesRelationKind;
  target: { kind: 'series' | 'fit' | 'group'; id: string; [key: string]: unknown };
  note?: string;
}
/** Superseded by variants and relations; still read and kept (docs/series.md). */
export interface Series extends JsonObject {
  format: 'exfa/series@1'; id: string; name: string;
  notes?: string; tags?: string[]; created?: string; modified?: string;
  members: SeriesMember[]; relations: SeriesRelation[];
}
/** Written by the site that publishes a package (docs/sharing.md §4). */
export interface Publication extends JsonObject {
  id: string; revision: number; url?: string; package_url?: string;
  author?: { name: string; [key: string]: unknown }; license?: string; published_at?: string;
}
export interface Package extends JsonObject {
  format: 'exfa/package@1';
  /** `folder`: a collection or set; `id` is the folder. */
  root: { kind: 'fit' | 'group' | 'folder'; id: string };
  library: Library;          // dependency closure only
  publication?: Publication;
}
export interface Workspace extends JsonObject {
  format: 'exfa/workspace@1'; id: string; name: string; notes?: string; i18n?: Translations;
  defaults: Record<string, unknown>;  // host-defined default scope keys
  library: Library;
}
export interface Library extends JsonObject {
  format: 'exfa/library@1';
  folders: string[];
  fits: Record<string, FitDocument>;
  characters: Record<string, Character>;
  damage_patterns: Record<string, DamagePattern>;
  target_profiles: Record<string, TargetProfile>;
  scenarios: Record<string, Scenario>;
  fleets: Record<string, Fleet>;
  groups: Record<string, Group>;
  /** Since 1.5. */
  series?: Record<string, Series>;
  /** Descriptions of collections and sets, by folder. Since 1.6. */
  folder_info?: Record<string, FolderInfo>;
}
export interface FitRequestScenario extends JsonObject {
  id: string;
  target: JsonObject;
  params?: JsonObject;
  settings?: JsonObject;
}
export interface FitRequestModule {
  id?: string;
  type_id: number;
  slot: Slot;
  state: ModState;
  charge_type_id: number | null;
  mutation: Mutation | null;
  spool: { type: 'spool_scale'; amount: number } | null;
}
export interface ProjectedFitSelect { module_ids?: string[]; drone_ids?: string[]; fighter_ids?: string[] }
export type FitRequestProjected =
  | { kind: 'module'; module: { type_id: number; state: ModState; charge_type_id: number | null }; amount: number; distance_m: number | null }
  | { kind: 'drone'; drone: { type_id: number; quantity: number; active: number }; amount: number; distance_m: number | null }
  | { kind: 'fighter'; fighter: { type_id: number; quantity: number; active: true; abilities: null }; amount: number; distance_m: number | null }
  | { kind: 'fit'; fit: FitRequest; amount: number; distance_m: number | null; select?: ProjectedFitSelect };
export interface FitRequest extends JsonObject {
  schema_version: 1;
  ship: { type_id: number; mode_type_id: number | null };
  character: {
    skills: { default_level: number; levels: Record<string, number> };
    security_status: number | null;
    alpha_clone: boolean;
  };
  modules: FitRequestModule[];
  drones: { id?: string; type_id: number; quantity: number; active: number; mutation?: Mutation }[];
  fighters: { id?: string; type_id: number; quantity: number; active: boolean; abilities: number[] | null }[];
  implants: number[];
  boosters: { type_id: number; side_effects: number[] }[];
  cargo: { id?: string; type_id: number; quantity: number }[];
  fleet: { buffs: { buff_id: number; value: number }[]; booster_fits: FitRequest[] };
  projected: FitRequestProjected[];
  environment: { effect_type_ids: number[]; system_security: Security | null };
  damage_pattern: Pick<DamagePattern, 'em' | 'thermal' | 'kinetic' | 'explosive'> | null;
  target_profile: Pick<TargetProfile, 'em' | 'thermal' | 'kinetic' | 'explosive' | 'signature_radius' | 'max_velocity' | 'radius'> | null;
  overrides: { type_id: number; attribute_id: number; value: number }[];
  options: {
    factor_reload: boolean;
    default_spool: { type: 'spool_scale'; amount: number };
    rah: 'adapt' | 'disable';
    include_attributes: 'none';
    sources: false;
    validate: true;
    cap_sim: { reload: false; stagger: false; max_time_s: null };
  };
  scenarios?: FitRequestScenario[];
}
export interface ResolveContext { library: Library; depth?: number; document_id?: string; refs?: FitDocument['refs']; links?: FitDocument['links'] }
export interface ResolveOptions {
  /** Without it the main. */
  variant?: string | null;
  /** A version of the main or variant. */
  version?: string | null;
  branch?: string | null;
  /** Choices among the alternatives, after `branch`. */
  picks?: Record<string, number>;
}

export class FormatError extends Error {
  constructor(public readonly code: string, message = code) {
    super(message);
    this.name = 'FormatError';
  }
}
