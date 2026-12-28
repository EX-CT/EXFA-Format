import { referencedFit, selectLoadout } from './loadout.js';
import { resolveFit } from './resolve.js';
import type {
  FitRequest, FitRequestProjected, FitRequestScenario, Group, GroupRelation, GroupSide, JsonObject, Library,
  ProjectedFitSelect, ResolveOptions,
} from './types.js';

const clone = <T>(value: T): T => structuredClone(value);
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** A fresh empty group document (`exfa/group@1`). */
export function newGroup(name?: string, id?: string): Group {
  return { format: 'exfa/group@1', id: id ?? uid(), name: name ?? 'New group', actors: [], relations: [] };
}

/** An engine BatchRequest (`fits` form): one resolved FitRequest per group actor. */
export interface GroupBatchRequest {
  batch_version: 1;
  fits: { id: string; label: string; fit: FitRequest }[];
}

export type GroupDiagnosticSeverity = 'error' | 'warning' | 'info';
/** `error`: something was skipped; `warning`: computed, but probably not what was meant; `info`: a modelling note. */
export interface GroupDiagnostic {
  code: string;
  severity: GroupDiagnosticSeverity;
  message: string;
  actor_id?: string;
  relation_id?: string;
  item_ids?: string[];
}

/** One actor of a group whose fit is already a FitRequest (hosts without a library use this directly). */
export interface GroupActorRequest {
  id: string;
  request: FitRequest;
  label?: string;
  side?: GroupSide;
  count?: number;
  /** Only used in messages. */
  fit_id?: string;
}
export interface CompiledGroupActor { id: string; label: string; side: GroupSide; count: number }
/** One attacker -> target edge; its result is the source entry's `scenario_results[]` item with this `scenario_id`. */
export interface CompiledGroupAttack { scenario_id: string; relation_id: string; source: string; target: string; amount: number }

export interface CompiledGroup {
  request: GroupBatchRequest;
  actors: CompiledGroupActor[];
  attacks: CompiledGroupAttack[];
  diagnostics: GroupDiagnostic[];
  /** Messages of the `error` and `warning` diagnostics. */
  issues: string[];
}

interface ActorState extends CompiledGroupActor {
  base: FitRequest;
  fitId: string;
  explicitCount: boolean;
  /** Sources of the enabled command relations that cover this actor. */
  commandedBy: string[];
  projected: FitRequestProjected[];
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * Lowers actors + relations into one engine BatchRequest. Relations are applied in three passes, so their order in
 * the document never matters:
 *   1. `command`: the source joins the target's `fleet.booster_fits[]`.
 *   2. `project`: the source, with the command boosts it receives itself, joins the target's `projected[]`.
 *   3. `attack`: the target, with everything passes 1 and 2 put on it, becomes a scenario target of the source.
 * Every nested fit is a flat snapshot (no projections, boosters at most one level deep), so requests cannot grow
 * exponentially when ships project on each other.
 *
 * Stacks: an actor with `count` N is N identical ships and has one `fits[]` entry. A relation puts `amount` source
 * ships on ONE ship of each target actor; the target entry describes that ship.
 */
export function lowerGroup(actors: GroupActorRequest[], relations: GroupRelation[] = []): CompiledGroup {
  const diagnostics: GroupDiagnostic[] = [];
  const report = (severity: GroupDiagnosticSeverity, code: string, message: string, extra: Partial<GroupDiagnostic> = {}) => {
    diagnostics.push({ code, severity, message, ...extra });
  };

  const states = new Map<string, ActorState>();
  for (const actor of actors) {
    if (states.has(actor.id)) {
      report('error', 'DUPLICATE_ACTOR', `actor '${actor.id}': duplicate actor id`, { actor_id: actor.id });
      continue;
    }
    let count = 1;
    if (actor.count !== undefined) {
      if (Number.isInteger(actor.count) && actor.count >= 1) count = actor.count;
      else report('error', 'BAD_COUNT', `actor '${actor.id}': count must be a whole number of at least 1`, { actor_id: actor.id });
    }
    states.set(actor.id, {
      id: actor.id, label: actor.label ?? actor.id, side: actor.side === 'hostile' ? 'hostile' : 'friendly', count,
      base: actor.request, fitId: actor.fit_id ?? actor.id, explicitCount: actor.count !== undefined, commandedBy: [], projected: [],
    });
  }

  const active = relations.filter((relation) => {
    if (relation.enabled === false) return false;
    if (relation.kind !== 'project' && relation.kind !== 'command' && relation.kind !== 'attack') {
      report('error', 'UNKNOWN_KIND', `relation '${relation.id}': unknown kind '${relation.kind}'`, { relation_id: relation.id });
      return false;
    }
    if (!states.has(relation.source)) {
      report('error', 'SOURCE_MISSING', `relation '${relation.id}': source actor '${relation.source}' is missing or unresolved`, { relation_id: relation.id });
      return false;
    }
    if (relation.amount !== undefined && !positive(relation.amount)) {
      report('error', 'BAD_AMOUNT', `relation '${relation.id}': amount must be greater than 0`, { relation_id: relation.id });
      return false;
    }
    return true;
  });

  /** Targets that resolve; a ship cannot target itself, but ships of one stack can project on each other. */
  const targetsOf = (relation: GroupRelation, source: ActorState): ActorState[] => (relation.targets ?? []).flatMap((id) => {
    const target = states.get(id);
    if (!target) {
      report('error', 'TARGET_MISSING', `relation '${relation.id}': target actor '${id}' is missing or unresolved`, { relation_id: relation.id });
      return [];
    }
    if (target === source && !(relation.kind === 'project' && source.count > 1)) {
      report('error', 'SELF_TARGET', `relation '${relation.id}': '${source.label}' cannot target itself`, { relation_id: relation.id, actor_id: source.id });
      return [];
    }
    return [target];
  });
  const amountOf = (relation: GroupRelation, source: ActorState, target: ActorState): number =>
    relation.amount ?? (target === source ? source.count - 1 : source.count);

  // ---- 1. command
  for (const relation of active) {
    if (relation.kind !== 'command') continue;
    const source = states.get(relation.source)!;
    const ignored = [
      ...(relation.amount !== undefined ? ['amount'] : []),
      ...(relation.distance_m != null ? ['distance_m'] : []),
      ...(relation.source_item_ids?.length ? ['source_item_ids'] : []),
    ];
    if (ignored.length) {
      report('warning', 'FIELDS_IGNORED', `relation '${relation.id}': ${ignored.join(', ')} have no effect on a command relation`, { relation_id: relation.id });
    }
    for (const target of targetsOf(relation, source)) {
      if (target.side !== source.side) {
        report('warning', 'COMMAND_ACROSS_SIDES', `relation '${relation.id}': '${source.label}' boosts '${target.label}' on the other side`, { relation_id: relation.id });
      }
      if (!target.commandedBy.includes(source.id)) target.commandedBy.push(source.id);
    }
  }
  /** The fit alone: no projections and no scenarios; its own booster fits stay only where `boosters` keeps them. */
  const snapshot = (state: ActorState, boosters: FitRequest[]): FitRequest => {
    const { scenarios: _scenarios, ...fit } = state.base;
    return clone({ ...fit, projected: [], fleet: { ...state.base.fleet, booster_fits: boosters } }) as FitRequest;
  };
  const boostersOf = (state: ActorState): FitRequest[] =>
    [...state.base.fleet.booster_fits, ...state.commandedBy.map((id) => snapshot(states.get(id)!, []))];

  // ---- 2. project
  const assigned = new Map<string, { all: number; items: Map<string, number>; largest: number }>();
  const projectedOn = new Set<string>(); // `${source}\n${target}`
  for (const relation of active) {
    if (relation.kind !== 'project') continue;
    const source = states.get(relation.source)!;
    let select: ProjectedFitSelect | undefined;
    if (relation.source_item_ids?.length) {
      const ids = { module_ids: [] as string[], drone_ids: [] as string[], fighter_ids: [] as string[] };
      for (const itemId of relation.source_item_ids) {
        if (source.base.modules.some((item) => item.id === itemId)) ids.module_ids.push(itemId);
        else if (source.base.drones.some((item) => item.id === itemId)) ids.drone_ids.push(itemId);
        else if (source.base.fighters.some((item) => item.id === itemId)) ids.fighter_ids.push(itemId);
        else {
          report('error', 'ITEM_MISSING', `relation '${relation.id}': unknown source item '${itemId}' in fit '${source.fitId}'`,
            { relation_id: relation.id, item_ids: [itemId] });
        }
      }
      select = ids;
    }
    for (const target of targetsOf(relation, source)) {
      const amount = amountOf(relation, source, target);
      const entry: Extract<FitRequestProjected, { kind: 'fit' }> = {
        kind: 'fit', fit: snapshot(source, boostersOf(source)), amount, distance_m: relation.distance_m ?? null,
      };
      if (select) entry.select = clone(select);
      target.projected.push(entry);
      projectedOn.add(`${source.id}\n${target.id}`);
      if (relation.area === true) continue;
      const use = assigned.get(source.id) ?? { all: 0, items: new Map<string, number>(), largest: 0 };
      assigned.set(source.id, use);
      use.largest = Math.max(use.largest, amount);
      if (!select) use.all += amount;
      else for (const id of [...select.module_ids!, ...select.drone_ids!, ...select.fighter_ids!]) use.items.set(id, (use.items.get(id) ?? 0) + amount);
    }
  }
  for (const [id, use] of assigned) {
    const source = states.get(id)!;
    // documents written before `count` existed used `amount` alone for the number of source ships
    const ships = source.explicitCount ? source.count : Math.max(1, use.largest);
    const over = [...use.items].filter(([, amount]) => use.all + amount > ships).map(([item]) => item);
    const most = use.all + Math.max(0, ...use.items.values());
    if (most > ships) {
      report('warning', 'ITEM_OVER_ASSIGNED',
        `actor '${source.label}': ${over.length ? 'the same items are' : 'the whole fit is'} assigned to targets ${most} times, but there ${ships === 1 ? 'is 1 ship' : `are ${ships} ships`}`,
        { actor_id: id, ...(over.length ? { item_ids: over } : {}) });
    }
    if (source.projected.length) {
      report('info', 'SOURCE_EFFECTS_NOT_CHAINED',
        `actor '${source.label}': effects projected on it do not change what it projects on others`, { actor_id: id });
    }
  }

  const complete = (state: ActorState): FitRequest => clone({
    ...state.base,
    fleet: { ...state.base.fleet, booster_fits: boostersOf(state) },
    projected: [...state.base.projected, ...state.projected],
  }) as FitRequest;

  // ---- 3. attack
  const requests = new Map([...states.values()].map((state) => [state.id, complete(state)]));
  const attacks: CompiledGroupAttack[] = [];
  const attacking = new Map<string, { total: number; largest: number }>();
  for (const relation of active) {
    if (relation.kind !== 'attack') continue;
    const source = states.get(relation.source)!;
    if (relation.source_item_ids?.length) {
      report('warning', 'FIELDS_IGNORED', `relation '${relation.id}': source_item_ids have no effect on an attack relation (every weapon fires)`, { relation_id: relation.id });
    }
    for (const target of targetsOf(relation, source)) {
      const amount = amountOf(relation, source, target);
      if (target.side === source.side) {
        report('warning', 'ATTACK_SAME_SIDE', `relation '${relation.id}': '${source.label}' attacks '${target.label}' on its own side`, { relation_id: relation.id });
      }
      if (relation.settings?.apply_projected === true && projectedOn.has(`${source.id}\n${target.id}`)) {
        report('warning', 'EFFECTS_COUNTED_TWICE', `relation '${relation.id}': apply_projected repeats effects '${source.label}' already projects on '${target.label}'`, { relation_id: relation.id });
      }
      const params: JsonObject = Object.fromEntries(Object.entries({
        ...relation.params, ...(relation.distance_m != null ? { distance_m: relation.distance_m } : {}),
      }).filter(([, value]) => value !== null && value !== undefined));
      const { scenarios: _scenarios, ...targetFit } = complete(target);
      const scenario: FitRequestScenario = {
        id: `attack:${relation.id}:${target.id}`,
        target: { fit: targetFit, resist_mode: relation.resist_mode ?? 'auto' },
        ...(Object.keys(params).length ? { params: clone(params) } : {}),
        // webs and painters on the target are explicit `project` relations, so the attacker's own are not added again
        settings: { apply_projected: false, ...clone(relation.settings ?? {}) },
      };
      const request = requests.get(source.id)!;
      request.scenarios = [...(request.scenarios ?? []), scenario];
      attacks.push({ scenario_id: scenario.id, relation_id: relation.id, source: source.id, target: target.id, amount });
      const use = attacking.get(source.id) ?? { total: 0, largest: 0 };
      attacking.set(source.id, { total: use.total + amount, largest: Math.max(use.largest, amount) });
    }
  }
  for (const [id, use] of attacking) {
    const source = states.get(id)!;
    const ships = source.explicitCount ? source.count : Math.max(1, use.largest);
    if (use.total > ships) {
      report('warning', 'ATTACK_OVER_ASSIGNED',
        `actor '${source.label}': attacks with ${use.total} ships in total, but there ${ships === 1 ? 'is 1 ship' : `are ${ships} ships`}`, { actor_id: id });
    }
  }

  return {
    request: { batch_version: 1, fits: [...states.values()].map((state) => ({ id: state.id, label: state.label, fit: requests.get(state.id)! })) },
    actors: [...states.values()].map(({ id, label, side, count }) => ({ id, label, side, count })),
    attacks,
    diagnostics,
    issues: diagnostics.filter((entry) => entry.severity !== 'info').map((entry) => entry.message),
  };
}

/**
 * Resolves the actors of a group document and lowers it with `lowerGroup`. Inside a group only the group's relations
 * connect ships: a fit document's own booster / projected-fit links and its library fleets are left out (reported as
 * `LINKS_IGNORED`), so nothing outside the group changes the result and nothing is counted twice.
 * Problems are reported as diagnostics, not thrown.
 */
export function compileGroup(library: Library, group: Group, options: ResolveOptions = {}): CompiledGroup {
  const diagnostics: GroupDiagnostic[] = [];
  const actors: GroupActorRequest[] = [];
  for (const actor of group.actors) {
    const original = library.fits[actor.fit_id];
    if (!original) {
      diagnostics.push({ code: 'FIT_MISSING', severity: 'error', message: `actor '${actor.id}': fit not found: '${actor.fit_id}'`, actor_id: actor.id });
      continue;
    }
    const variant = actor.variant_id ? original.variants?.find(({ id }) => id === actor.variant_id) : undefined;
    const selected = referencedFit(library, actor.fit_id, actor.variant_id);
    if (!selected) {
      diagnostics.push({ code: 'VARIANT_MISSING', severity: 'error', message: `actor '${actor.id}': '${original.name}' has no variant '${actor.variant_id}'`, actor_id: actor.id });
      continue;
    }
    // A set of choices belongs to one main or variant; it is used by the actors that have it.
    const doc = options.branch && (!variant || selected.branches.some(({ id }) => id === options.branch)) ? selectLoadout(selected, { branch: options.branch }) : selected;
    const label = actor.label ?? (variant ? `${doc.name}, ${variant.name}` : doc.name);
    const linked = Boolean(doc.links.booster_fit_ids?.length || doc.links.projected_fits?.length)
      || Object.values(library.fleets).some((fleet) => fleet.members.some((member) => member.fit_id === doc.id)
        && fleet.members.some((member) => member.role === 'command' && member.fit_id !== doc.id));
    if (linked) {
      diagnostics.push({
        code: 'LINKS_IGNORED', severity: 'info', actor_id: actor.id,
        message: `actor '${label}': the fit's own boosters and projected fits are not used inside a group`,
      });
    }
    actors.push({
      id: actor.id, label, fit_id: doc.id,
      ...(actor.side !== undefined ? { side: actor.side } : {}), ...(actor.count !== undefined ? { count: actor.count } : {}),
      request: resolveFit(doc.fit, { library, depth: 0, refs: doc.refs }),
    });
  }
  const compiled = lowerGroup(actors, group.relations ?? []);
  const all = [...diagnostics, ...compiled.diagnostics];
  return { ...compiled, diagnostics: all, issues: all.filter((entry) => entry.severity !== 'info').map((entry) => entry.message) };
}

// ---- results

/** The parts of an engine BatchResponse the summary reads. */
export interface GroupBatchResponse { results?: { id?: string; stats?: JsonObject; error?: { code: string; message: string } }[] }

export interface GroupSideSummary {
  side: GroupSide;
  ships: number;
  /** Paper values, every ship of the side: HP/s, HP, EHP. */
  dps: number; volley: number; ehp: number;
  /** Slowest ship (m/s) and slowest align (s); null without a computed ship. */
  min_speed: number | null; max_align_s: number | null;
  /** False when a fit of this side failed, so the sums leave it out. */
  complete: boolean;
}
export interface GroupEngagementAttacker { source: string; relation_id: string; amount: number; dps: number | null; volley: number | null; error?: string }
/** Everything that shoots at one ship of a target actor. */
export interface GroupEngagement {
  target: string;
  attackers: GroupEngagementAttacker[];
  /** After resists, range and tracking: HP/s and HP of all attackers together. */
  dps: number; volley: number;
  /** Raw HP/s the target regains, sustained, including remote repairs projected on it. */
  repair: number | null;
  /** Raw hit points of the target. */
  hp: number | null;
  /** Estimate: hp / (dps - repair); null when the target holds or a number is missing. Uses one resist layer. */
  time_to_kill_s: number | null;
  /** The sustained repair covers the incoming damage; null when a number is missing. */
  holds: boolean | null;
  complete: boolean;
}
export interface GroupSummary { sides: GroupSideSummary[]; engagements: GroupEngagement[] }

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const at = (root: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as JsonObject)[key] : undefined), root);

/** Adds up the engine's results of a compiled group: totals per side and incoming damage per attacked ship. */
export function summarizeGroup(compiled: Pick<CompiledGroup, 'actors' | 'attacks'>, response: GroupBatchResponse): GroupSummary {
  const stats = new Map<string, JsonObject>();
  for (const row of response.results ?? []) if (row.id !== undefined && row.stats && !row.error) stats.set(row.id, row.stats);

  const sides = (['friendly', 'hostile'] as const).flatMap((side): GroupSideSummary[] => {
    const members = compiled.actors.filter((actor) => actor.side === side);
    if (!members.length) return [];
    const result: GroupSideSummary = { side, ships: 0, dps: 0, volley: 0, ehp: 0, min_speed: null, max_align_s: null, complete: true };
    for (const actor of members) {
      result.ships += actor.count;
      const own = stats.get(actor.id);
      if (!own) { result.complete = false; continue; }
      result.dps += actor.count * (num(at(own, 'offense', 'total', 'dps', 'total')) ?? 0);
      result.volley += actor.count * (num(at(own, 'offense', 'total', 'volley', 'total')) ?? 0);
      result.ehp += actor.count * (num(at(own, 'defense', 'ehp', 'total')) ?? 0);
      const speed = num(at(own, 'navigation', 'max_velocity'));
      if (speed !== null) result.min_speed = result.min_speed === null ? speed : Math.min(result.min_speed, speed);
      const align = num(at(own, 'navigation', 'align_time_s'));
      if (align !== null) result.max_align_s = result.max_align_s === null ? align : Math.max(result.max_align_s, align);
    }
    return [result];
  });

  const byTarget = new Map<string, GroupEngagement>();
  for (const attack of compiled.attacks) {
    let engagement = byTarget.get(attack.target);
    if (!engagement) {
      const own = stats.get(attack.target);
      const sustained = at(own, 'defense', 'tank', 'sustained');
      engagement = {
        target: attack.target, attackers: [], dps: 0, volley: 0,
        repair: sustained && typeof sustained === 'object' ? Object.values(sustained).reduce<number>((sum, value) => sum + (num(value) ?? 0), 0) : null,
        hp: num(at(own, 'defense', 'hp', 'total')), time_to_kill_s: null, holds: null, complete: true,
      };
      byTarget.set(attack.target, engagement);
    }
    const rows = at(stats.get(attack.source), 'scenario_results');
    const row = Array.isArray(rows) ? rows.find((entry) => at(entry, 'id') === attack.scenario_id) : undefined;
    const dps = num(at(row, 'dps')), volley = num(at(row, 'volley'));
    const error = at(row, 'error', 'code');
    engagement.attackers.push({
      source: attack.source, relation_id: attack.relation_id, amount: attack.amount, dps, volley,
      ...(typeof error === 'string' ? { error } : {}),
    });
    if (dps === null) engagement.complete = false;
    engagement.dps += attack.amount * (dps ?? 0);
    engagement.volley += attack.amount * (volley ?? 0);
  }
  for (const engagement of byTarget.values()) {
    if (!engagement.complete || engagement.repair === null) continue;
    engagement.holds = engagement.dps <= engagement.repair;
    if (!engagement.holds && engagement.hp !== null) engagement.time_to_kill_s = engagement.hp / (engagement.dps - engagement.repair);
  }
  return { sides, engagements: [...byTarget.values()] };
}
