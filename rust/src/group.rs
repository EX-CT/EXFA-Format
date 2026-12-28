use crate::branches::apply_branch;
use crate::loadout::referenced_fit;
use crate::resolve::{resolve_fit, ResolveOptions};
use crate::types::{Group, GroupRelation, GroupRelationKind, GroupSide, Library};
use crate::util::{uid, whole_numbers};
use crate::FormatError;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

/// A fresh empty group document (`exfa/group@1`).
pub fn new_group(name: Option<&str>, id: Option<&str>) -> Group {
    Group {
        format: "exfa/group@1".to_owned(),
        id: id.map(str::to_owned).unwrap_or_else(uid),
        name: name.unwrap_or("New group").to_owned(),
        ..Group::default()
    }
}

/// `Error`: something was skipped; `Warning`: computed, but probably not what was meant; `Info`: a modelling note.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GroupDiagnosticSeverity {
    Error,
    Warning,
    Info,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GroupDiagnostic {
    pub code: String,
    pub severity: GroupDiagnosticSeverity,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actor_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relation_id: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub item_ids: Vec<String>,
}

/// One actor of a group whose fit is already a FitRequest (hosts without a library use this directly).
#[derive(Clone, Debug, Default)]
pub struct GroupActorRequest {
    pub id: String,
    pub request: Value,
    pub label: Option<String>,
    pub side: Option<GroupSide>,
    pub count: Option<f64>,
    /// Only used in messages.
    pub fit_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CompiledGroupActor {
    pub id: String,
    pub label: String,
    pub side: GroupSide,
    pub count: u64,
}

/// One attacker -> target edge; its result is the source entry's `scenario_results[]` item with this `scenario_id`.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CompiledGroupAttack {
    pub scenario_id: String,
    pub relation_id: String,
    pub source: String,
    pub target: String,
    pub amount: f64,
}

#[derive(Clone, Debug)]
pub struct CompiledGroup {
    pub request: Value,
    pub actors: Vec<CompiledGroupActor>,
    pub attacks: Vec<CompiledGroupAttack>,
    pub diagnostics: Vec<GroupDiagnostic>,
    /// Messages of the `Error` and `Warning` diagnostics.
    pub issues: Vec<String>,
}

#[derive(Default)]
struct Report(Vec<GroupDiagnostic>);

impl Report {
    fn add(&mut self, severity: GroupDiagnosticSeverity, code: &str, message: String) -> &mut GroupDiagnostic {
        self.0.push(GroupDiagnostic {
            code: code.to_owned(), severity, message, actor_id: None, relation_id: None, item_ids: Vec::new(),
        });
        self.0.last_mut().expect("just pushed")
    }

    fn actor(&mut self, severity: GroupDiagnosticSeverity, code: &str, actor: &str, message: String) -> &mut GroupDiagnostic {
        let entry = self.add(severity, code, message);
        entry.actor_id = Some(actor.to_owned());
        entry
    }

    fn relation(&mut self, severity: GroupDiagnosticSeverity, code: &str, relation: &str, message: String) -> &mut GroupDiagnostic {
        let entry = self.add(severity, code, message);
        entry.relation_id = Some(relation.to_owned());
        entry
    }

    fn issues(&self) -> Vec<String> {
        self.0.iter().filter(|entry| entry.severity != GroupDiagnosticSeverity::Info).map(|entry| entry.message.clone()).collect()
    }
}

struct ActorState {
    actor: CompiledGroupActor,
    base: Value,
    fit_id: String,
    explicit_count: bool,
    /// Indexes of the sources of the enabled command relations that cover this actor.
    commanded_by: Vec<usize>,
    projected: Vec<Value>,
}

/// Source ships already assigned: by whole-fit relations, per item (in first-use order), and the largest single amount.
#[derive(Default)]
struct Assigned {
    all: f64,
    items: Vec<(String, f64)>,
    largest: f64,
}

const NO_VALUES: &Vec<Value> = &Vec::new();

fn list<'a>(value: &'a Value, pointer: &str) -> &'a Vec<Value> {
    value.pointer(pointer).and_then(Value::as_array).unwrap_or(NO_VALUES)
}

/// The fit with other boosters and projections, without its scenarios.
fn with_effects(base: &Value, boosters: Vec<Value>, projected: Vec<Value>) -> Value {
    let mut fit = base.clone();
    if let Some(object) = fit.as_object_mut() {
        object.remove("scenarios");
        object.insert("projected".to_owned(), Value::Array(projected));
        if let Some(fleet) = object.entry("fleet").or_insert_with(|| json!({ "buffs": [] })).as_object_mut() {
            fleet.insert("booster_fits".to_owned(), Value::Array(boosters));
        }
    }
    fit
}

fn boosters_of(states: &[ActorState], index: usize) -> Vec<Value> {
    let state = &states[index];
    let mut boosters = list(&state.base, "/fleet/booster_fits").clone();
    boosters.extend(state.commanded_by.iter().map(|&source| with_effects(&states[source].base, Vec::new(), Vec::new())));
    boosters
}

fn complete(states: &[ActorState], index: usize) -> Value {
    let state = &states[index];
    let mut projected = list(&state.base, "/projected").clone();
    projected.extend(state.projected.iter().cloned());
    with_effects(&state.base, boosters_of(states, index), projected)
}

/// Targets that resolve; a ship cannot target itself, but ships of one stack can project on each other.
fn targets_of(relation: &GroupRelation, source: usize, states: &[ActorState], index: &HashMap<String, usize>, report: &mut Report) -> Vec<usize> {
    let mut targets = Vec::new();
    for id in &relation.targets {
        let Some(&target) = index.get(id) else {
            report.relation(GroupDiagnosticSeverity::Error, "TARGET_MISSING", &relation.id,
                format!("relation '{}': target actor '{}' is missing or unresolved", relation.id, id));
            continue;
        };
        let own = &states[source].actor;
        if target == source && !(relation.kind == GroupRelationKind::Project && own.count > 1) {
            report.relation(GroupDiagnosticSeverity::Error, "SELF_TARGET", &relation.id,
                format!("relation '{}': '{}' cannot target itself", relation.id, own.label)).actor_id = Some(own.id.clone());
            continue;
        }
        targets.push(target);
    }
    targets
}

fn amount_of(relation: &GroupRelation, source: usize, target: usize, states: &[ActorState]) -> f64 {
    let count = states[source].actor.count;
    relation.amount.unwrap_or(if source == target { count - 1 } else { count } as f64)
}

/// Ships available for assignment. Documents written before `count` existed used `amount` alone for that number.
fn ships_of(state: &ActorState, largest: f64) -> f64 {
    if state.explicit_count { state.actor.count as f64 } else { largest.max(1.0) }
}

fn ships_text(ships: f64) -> String {
    if ships == 1.0 { "is 1 ship".to_owned() } else { format!("are {ships} ships") }
}

/// Lowers actors + relations into one engine BatchRequest. Relations are applied in three passes, so their order in
/// the document never matters:
///   1. `command`: the source joins the target's `fleet.booster_fits[]`.
///   2. `project`: the source, with the command boosts it receives itself, joins the target's `projected[]`.
///   3. `attack`: the target, with everything passes 1 and 2 put on it, becomes a scenario target of the source.
/// Every nested fit is a flat snapshot (no projections, boosters at most one level deep), so requests cannot grow
/// exponentially when ships project on each other.
///
/// Stacks: an actor with `count` N is N identical ships and has one `fits[]` entry. A relation puts `amount` source
/// ships on ONE ship of each target actor; the target entry describes that ship.
pub fn lower_group(actors: Vec<GroupActorRequest>, relations: &[GroupRelation]) -> CompiledGroup {
    use GroupDiagnosticSeverity::{Error, Info, Warning};
    let mut report = Report::default();
    let mut states: Vec<ActorState> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for actor in actors {
        if index.contains_key(&actor.id) {
            report.actor(Error, "DUPLICATE_ACTOR", &actor.id, format!("actor '{}': duplicate actor id", actor.id));
            continue;
        }
        let count = match actor.count {
            None => 1,
            Some(count) if count >= 1.0 && count.fract() == 0.0 => count as u64,
            Some(_) => {
                report.actor(Error, "BAD_COUNT", &actor.id, format!("actor '{}': count must be a whole number of at least 1", actor.id));
                1
            }
        };
        index.insert(actor.id.clone(), states.len());
        states.push(ActorState {
            fit_id: actor.fit_id.unwrap_or_else(|| actor.id.clone()),
            actor: CompiledGroupActor {
                label: actor.label.unwrap_or_else(|| actor.id.clone()), id: actor.id, side: actor.side.unwrap_or_default(), count,
            },
            base: actor.request,
            explicit_count: actor.count.is_some(),
            commanded_by: Vec::new(),
            projected: Vec::new(),
        });
    }

    let mut active: Vec<(&GroupRelation, usize)> = Vec::new();
    for relation in relations.iter().filter(|relation| relation.enabled != Some(false)) {
        let Some(&source) = index.get(&relation.source) else {
            report.relation(Error, "SOURCE_MISSING", &relation.id,
                format!("relation '{}': source actor '{}' is missing or unresolved", relation.id, relation.source));
            continue;
        };
        if relation.amount.is_some_and(|amount| !(amount.is_finite() && amount > 0.0)) {
            report.relation(Error, "BAD_AMOUNT", &relation.id, format!("relation '{}': amount must be greater than 0", relation.id));
            continue;
        }
        active.push((relation, source));
    }
    let of_kind = |kind: GroupRelationKind| active.iter().filter(move |(relation, _)| relation.kind == kind).copied().collect::<Vec<_>>();

    // ---- 1. command
    for (relation, source) in of_kind(GroupRelationKind::Command) {
        let mut ignored = Vec::new();
        if relation.amount.is_some() { ignored.push("amount"); }
        if relation.distance_m.as_ref().is_some() { ignored.push("distance_m"); }
        if !relation.source_item_ids.is_empty() { ignored.push("source_item_ids"); }
        if !ignored.is_empty() {
            report.relation(Warning, "FIELDS_IGNORED", &relation.id,
                format!("relation '{}': {} have no effect on a command relation", relation.id, ignored.join(", ")));
        }
        for target in targets_of(relation, source, &states, &index, &mut report) {
            if states[target].actor.side != states[source].actor.side {
                report.relation(Warning, "COMMAND_ACROSS_SIDES", &relation.id, format!("relation '{}': '{}' boosts '{}' on the other side",
                    relation.id, states[source].actor.label, states[target].actor.label));
            }
            if !states[target].commanded_by.contains(&source) {
                states[target].commanded_by.push(source);
            }
        }
    }

    // ---- 2. project
    let mut assigned: Vec<(usize, Assigned)> = Vec::new();
    let mut projected_on: HashSet<(usize, usize)> = HashSet::new();
    for (relation, source) in of_kind(GroupRelationKind::Project) {
        let mut selected: Vec<String> = Vec::new();
        let select = (!relation.source_item_ids.is_empty()).then(|| {
            let mut ids: [Vec<String>; 3] = Default::default();
            for item_id in &relation.source_item_ids {
                let kind = ["/modules", "/drones", "/fighters"].iter()
                    .position(|pointer| list(&states[source].base, pointer).iter().any(|item| item["id"] == json!(item_id)));
                match kind {
                    Some(kind) => ids[kind].push(item_id.clone()),
                    None => report.relation(Error, "ITEM_MISSING", &relation.id,
                        format!("relation '{}': unknown source item '{}' in fit '{}'", relation.id, item_id, states[source].fit_id))
                        .item_ids = vec![item_id.clone()],
                }
            }
            selected = ids.concat();
            json!({ "module_ids": ids[0], "drone_ids": ids[1], "fighter_ids": ids[2] })
        });
        for target in targets_of(relation, source, &states, &index, &mut report) {
            let amount = amount_of(relation, source, target, &states);
            let mut entry = json!({
                "kind": "fit",
                "fit": with_effects(&states[source].base, boosters_of(&states, source), Vec::new()),
                "amount": amount,
                "distance_m": relation.distance_m.as_ref().copied(),
            });
            if let Some(select) = &select {
                entry["select"] = select.clone();
            }
            states[target].projected.push(entry);
            projected_on.insert((source, target));
            if relation.area == Some(true) {
                continue;
            }
            let position = assigned.iter().position(|(id, _)| *id == source).unwrap_or_else(|| {
                assigned.push((source, Assigned::default()));
                assigned.len() - 1
            });
            let usage = &mut assigned[position].1;
            usage.largest = usage.largest.max(amount);
            if select.is_none() {
                usage.all += amount;
            }
            for id in &selected {
                match usage.items.iter_mut().find(|(item, _)| item == id) {
                    Some((_, used)) => *used += amount,
                    None => usage.items.push((id.clone(), amount)),
                }
            }
        }
    }
    for (source, usage) in &assigned {
        let state = &states[*source];
        let ships = ships_of(state, usage.largest);
        let over = usage.items.iter().filter(|(_, amount)| usage.all + amount > ships).map(|(item, _)| item.clone()).collect::<Vec<_>>();
        let most = usage.all + usage.items.iter().map(|(_, amount)| *amount).fold(0.0, f64::max);
        if most > ships {
            let what = if over.is_empty() { "the whole fit is" } else { "the same items are" };
            report.actor(Warning, "ITEM_OVER_ASSIGNED", &state.actor.id, format!(
                "actor '{}': {what} assigned to targets {most} times, but there {}", state.actor.label, ships_text(ships),
            )).item_ids = over;
        }
        if !state.projected.is_empty() {
            report.actor(Info, "SOURCE_EFFECTS_NOT_CHAINED", &state.actor.id,
                format!("actor '{}': effects projected on it do not change what it projects on others", state.actor.label));
        }
    }

    // ---- 3. attack
    let mut scenarios: Vec<Vec<Value>> = states.iter().map(|state| list(&state.base, "/scenarios").clone()).collect();
    let mut attacks: Vec<CompiledGroupAttack> = Vec::new();
    let mut attacking: Vec<(usize, f64, f64)> = Vec::new();
    for (relation, source) in of_kind(GroupRelationKind::Attack) {
        if !relation.source_item_ids.is_empty() {
            report.relation(Warning, "FIELDS_IGNORED", &relation.id,
                format!("relation '{}': source_item_ids have no effect on an attack relation (every weapon fires)", relation.id));
        }
        for target in targets_of(relation, source, &states, &index, &mut report) {
            let amount = amount_of(relation, source, target, &states);
            let (from, to) = (&states[source].actor, &states[target].actor);
            if from.side == to.side {
                report.relation(Warning, "ATTACK_SAME_SIDE", &relation.id,
                    format!("relation '{}': '{}' attacks '{}' on its own side", relation.id, from.label, to.label));
            }
            let own_effects = relation.settings.as_ref().and_then(|settings| settings.get("apply_projected")) == Some(&Value::Bool(true));
            if own_effects && projected_on.contains(&(source, target)) {
                report.relation(Warning, "EFFECTS_COUNTED_TWICE", &relation.id, format!(
                    "relation '{}': apply_projected repeats effects '{}' already projects on '{}'", relation.id, from.label, to.label));
            }
            let mut params = relation.params.clone().unwrap_or_default();
            if let Some(distance) = relation.distance_m.as_ref() {
                params.insert("distance_m".to_owned(), json!(distance));
            }
            params.retain(|_, value| !value.is_null());
            // webs and painters on the target are explicit `project` relations, so the attacker's own are not added again
            let mut settings: Map<String, Value> = Map::from_iter([("apply_projected".to_owned(), Value::Bool(false))]);
            settings.extend(relation.settings.clone().unwrap_or_default());
            let scenario_id = format!("attack:{}:{}", relation.id, to.id);
            let mut scenario = json!({
                "id": scenario_id,
                "target": { "fit": complete(&states, target), "resist_mode": relation.resist_mode.as_deref().unwrap_or("auto") },
                "settings": settings,
            });
            if !params.is_empty() {
                scenario["params"] = Value::Object(params);
            }
            scenarios[source].push(scenario);
            attacks.push(CompiledGroupAttack {
                scenario_id, relation_id: relation.id.clone(), source: from.id.clone(), target: to.id.clone(), amount,
            });
            match attacking.iter_mut().find(|(id, _, _)| *id == source) {
                Some((_, total, largest)) => {
                    *total += amount;
                    *largest = largest.max(amount);
                }
                None => attacking.push((source, amount, amount)),
            }
        }
    }
    for (source, total, largest) in attacking {
        let ships = ships_of(&states[source], largest);
        if total > ships {
            let own = &states[source].actor;
            report.actor(Warning, "ATTACK_OVER_ASSIGNED", &own.id,
                format!("actor '{}': attacks with {total} ships in total, but there {}", own.label, ships_text(ships)));
        }
    }

    let fits = scenarios.into_iter().enumerate().map(|(position, scenarios)| {
        let mut fit = complete(&states, position);
        if !scenarios.is_empty() {
            fit["scenarios"] = Value::Array(scenarios);
        }
        json!({ "id": states[position].actor.id, "label": states[position].actor.label, "fit": fit })
    }).collect::<Vec<_>>();
    let mut request = json!({ "batch_version": 1, "fits": fits });
    whole_numbers(&mut request);
    CompiledGroup {
        request,
        actors: states.into_iter().map(|state| state.actor).collect(),
        attacks,
        issues: report.issues(),
        diagnostics: report.0,
    }
}

/// Resolves the actors of a group document and lowers it with [`lower_group`]. Inside a group only the group's
/// relations connect ships: a fit document's own booster / projected-fit links and its library fleets are left out
/// (reported as `LINKS_IGNORED`), so nothing outside the group changes the result and nothing is counted twice.
/// Problems are reported as diagnostics, not returned as errors.
pub fn compile_group(library: &Library, group: &Group, options: &ResolveOptions) -> Result<CompiledGroup, FormatError> {
    let mut report = Report::default();
    let mut actors = Vec::new();
    for actor in &group.actors {
        let Some(original) = library.fits.get(&actor.fit_id) else {
            report.actor(GroupDiagnosticSeverity::Error, "FIT_MISSING", &actor.id, format!("actor '{}': fit not found: '{}'", actor.id, actor.fit_id));
            continue;
        };
        let Some(document) = referenced_fit(library, &actor.fit_id, actor.variant_id.as_deref()) else {
            let wanted = actor.variant_id.as_deref().unwrap_or_default();
            report.actor(GroupDiagnosticSeverity::Error, "VARIANT_MISSING", &actor.id, format!("actor '{}': '{}' has no variant '{wanted}'", actor.id, original.name));
            continue;
        };
        let mut document = document.into_owned();
        let variant = actor.variant_id.as_deref().and_then(|id| original.variants.iter().find(|variant| variant.id == id));
        // A set of choices belongs to one main or variant; it is used by the actors that have it.
        if let Some(branch) = options.branch.as_ref().filter(|id| variant.is_none() || document.branches.iter().any(|branch| branch.id == **id)) {
            document = apply_branch(&document, branch)?;
        }
        let label = actor.label.clone().unwrap_or_else(|| match variant {
            Some(variant) => format!("{}, {}", document.name, variant.name),
            None => document.name.clone(),
        });
        let in_boosted_fleet = library.fleets.values().any(|fleet| fleet.members.iter().any(|member| member.fit_id == document.id)
            && fleet.members.iter().any(|member| member.role == "command" && member.fit_id != document.id));
        if in_boosted_fleet || !document.links.booster_fit_ids.is_empty() || !document.links.projected_fits.is_empty() {
            report.actor(GroupDiagnosticSeverity::Info, "LINKS_IGNORED", &actor.id,
                format!("actor '{label}': the fit's own boosters and projected fits are not used inside a group"));
        }
        actors.push(GroupActorRequest {
            id: actor.id.clone(),
            request: resolve_fit(&document, library, 0, false)?,
            label: Some(label),
            side: actor.side,
            count: actor.count,
            fit_id: Some(document.id.clone()),
        });
    }
    let mut compiled = lower_group(actors, &group.relations);
    report.0.append(&mut compiled.diagnostics);
    compiled.issues = report.issues();
    compiled.diagnostics = report.0;
    Ok(compiled)
}

// ---- results

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GroupSideSummary {
    pub side: GroupSide,
    pub ships: u64,
    /// Paper values, every ship of the side: HP/s, HP, EHP.
    pub dps: f64,
    pub volley: f64,
    pub ehp: f64,
    /// Slowest ship (m/s) and slowest align (s).
    pub min_speed: Option<f64>,
    pub max_align_s: Option<f64>,
    /// False when a fit of this side failed, so the sums leave it out.
    pub complete: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GroupEngagementAttacker {
    pub source: String,
    pub relation_id: String,
    pub amount: f64,
    pub dps: Option<f64>,
    pub volley: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Everything that shoots at one ship of a target actor.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GroupEngagement {
    pub target: String,
    pub attackers: Vec<GroupEngagementAttacker>,
    /// After resists, range and tracking: HP/s and HP of all attackers together.
    pub dps: f64,
    pub volley: f64,
    /// Raw HP/s the target regains, sustained, including remote repairs projected on it.
    pub repair: Option<f64>,
    /// Raw hit points of the target.
    pub hp: Option<f64>,
    /// Estimate: hp / (dps - repair); `None` when the target holds or a number is missing. Uses one resist layer.
    pub time_to_kill_s: Option<f64>,
    /// The sustained repair covers the incoming damage; `None` when a number is missing.
    pub holds: Option<bool>,
    pub complete: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct GroupSummary {
    pub sides: Vec<GroupSideSummary>,
    pub engagements: Vec<GroupEngagement>,
}

/// Adds up the engine's BatchResponse of a compiled group: totals per side and incoming damage per attacked ship.
pub fn summarize_group(actors: &[CompiledGroupActor], attacks: &[CompiledGroupAttack], response: &Value) -> GroupSummary {
    let stats: HashMap<&str, &Value> = list(response, "/results").iter()
        .filter(|row| row.get("error").map_or(true, Value::is_null))
        .filter_map(|row| Some((row.get("id")?.as_str()?, row.get("stats")?)))
        .collect();
    let number = |id: &str, pointer: &str| stats.get(id).and_then(|own| own.pointer(pointer)).and_then(Value::as_f64);

    let sides = [GroupSide::Friendly, GroupSide::Hostile].into_iter().filter_map(|side| {
        let members = actors.iter().filter(|actor| actor.side == side).collect::<Vec<_>>();
        if members.is_empty() {
            return None;
        }
        let mut result = GroupSideSummary { side, ships: 0, dps: 0.0, volley: 0.0, ehp: 0.0, min_speed: None, max_align_s: None, complete: true };
        for actor in members {
            result.ships += actor.count;
            if !stats.contains_key(actor.id.as_str()) {
                result.complete = false;
                continue;
            }
            let count = actor.count as f64;
            result.dps += count * number(&actor.id, "/offense/total/dps/total").unwrap_or(0.0);
            result.volley += count * number(&actor.id, "/offense/total/volley/total").unwrap_or(0.0);
            result.ehp += count * number(&actor.id, "/defense/ehp/total").unwrap_or(0.0);
            if let Some(speed) = number(&actor.id, "/navigation/max_velocity") {
                result.min_speed = Some(result.min_speed.map_or(speed, |slowest| slowest.min(speed)));
            }
            if let Some(align) = number(&actor.id, "/navigation/align_time_s") {
                result.max_align_s = Some(result.max_align_s.map_or(align, |slowest| slowest.max(align)));
            }
        }
        Some(result)
    }).collect();

    let mut engagements: Vec<GroupEngagement> = Vec::new();
    for attack in attacks {
        let position = engagements.iter().position(|entry| entry.target == attack.target).unwrap_or_else(|| {
            let sustained = stats.get(attack.target.as_str()).and_then(|own| own.pointer("/defense/tank/sustained")).and_then(Value::as_object);
            engagements.push(GroupEngagement {
                target: attack.target.clone(), attackers: Vec::new(), dps: 0.0, volley: 0.0,
                repair: sustained.map(|values| values.values().filter_map(Value::as_f64).sum()),
                hp: number(&attack.target, "/defense/hp/total"), time_to_kill_s: None, holds: None, complete: true,
            });
            engagements.len() - 1
        });
        let row = stats.get(attack.source.as_str()).and_then(|own| own.get("scenario_results")).and_then(Value::as_array)
            .and_then(|rows| rows.iter().find(|row| row["id"] == json!(attack.scenario_id)));
        let value = |key: &str| row.and_then(|row| row.get(key)).and_then(Value::as_f64);
        let (dps, volley) = (value("dps"), value("volley"));
        let engagement = &mut engagements[position];
        engagement.attackers.push(GroupEngagementAttacker {
            source: attack.source.clone(), relation_id: attack.relation_id.clone(), amount: attack.amount, dps, volley,
            error: row.and_then(|row| row.pointer("/error/code")).and_then(Value::as_str).map(str::to_owned),
        });
        engagement.complete &= dps.is_some();
        engagement.dps += attack.amount * dps.unwrap_or(0.0);
        engagement.volley += attack.amount * volley.unwrap_or(0.0);
    }
    for engagement in &mut engagements {
        let (true, Some(repair)) = (engagement.complete, engagement.repair) else { continue };
        let holds = engagement.dps <= repair;
        engagement.holds = Some(holds);
        if !holds {
            engagement.time_to_kill_s = engagement.hp.map(|hp| hp / (engagement.dps - repair));
        }
    }
    GroupSummary { sides, engagements }
}
