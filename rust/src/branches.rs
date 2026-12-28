//! Alternatives: items of a fit that may be replaced, and named sets of choices (docs/levels.md §4).
//! Works on JSON values, step by step like ts/src/branches.ts.
use crate::digest::{canonical_text, to_value};
use crate::types::{Alternative, AlternativeOption, Branch, Fit, FitDocument, Presence};
use crate::util::uid;
use crate::FormatError;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// Alternative id -> position of the option.
pub type Picks = BTreeMap<String, usize>;

/// Lists whose items name their alternative with `alt_id`.
const LISTS: [&str; 4] = ["modules", "drones", "fighters", "cargo"];
const BARE: [&str; 2] = ["implants", "boosters"];

fn items(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}
/// Implants are plain type ids.
fn type_of(item: &Value) -> Option<f64> {
    if item.is_number() { item.as_f64() } else { item["type_id"].as_f64() }
}

/// The option with what it takes over from the first one.
fn complete(alternative: &Value, index: usize) -> Option<Value> {
    let options = items(&alternative["options"]);
    let (mut option, first) = (options.get(index)?.clone(), options.first()?);
    for key in ["charge_type_id", "quantity", "state"] {
        if let (None, Some(value)) = (option.get(key), first.get(key)) {
            option[key] = value.clone();
        }
    }
    Some(option)
}

fn put(item: &mut Value, option: &Value, list: &str) {
    item["type_id"] = option["type_id"].clone();
    if option["mutation"].is_object() {
        item["mutation"] = option["mutation"].clone();
    } else if let Some(map) = item.as_object_mut() {
        map.remove("mutation");
    }
    if list == "modules" {
        if let Some(charge) = option.get("charge_type_id") {
            item["charge_type_id"] = charge.clone();
        }
        if option["state"].is_string() {
            item["state"] = option["state"].clone();
        }
    } else if let Some(quantity) = option["quantity"].as_u64() {
        if let Some(active) = item["active"].as_u64() {
            item["active"] = json!(if Some(active) == item["quantity"].as_u64() { quantity } else { active.min(quantity) });
        }
        item["quantity"] = json!(quantity);
    }
}

/// `exact`: also the same rolled values. An option without any is still what a rolled item of its type was chosen as.
fn matches(item: &Value, option: &Value, list: &str, exact: bool) -> bool {
    type_of(option) == type_of(item)
        && (list != "modules" || option.get("charge_type_id").map_or(true, |charge| charge.as_f64() == item["charge_type_id"].as_f64()))
        && (list == "modules" || !option["quantity"].is_number() || option["quantity"].as_f64() == item["quantity"].as_f64())
        && (!(exact || option["mutation"].is_object()) || canonical_text(&option["mutation"]) == canonical_text(&item["mutation"]))
}

fn chosen(item: &Value, alternative: &Value, list: &str, exact: bool) -> Option<usize> {
    let find = |strict| (0..items(&alternative["options"]).len())
        .find(|index| complete(alternative, *index).is_some_and(|option| matches(item, &option, list, strict)));
    find(true).or_else(|| if exact { None } else { find(false) })
}

/// The fit with the option `want` says in the place of every alternative; `None` leaves the item as it is.
fn choose(fit: &Value, alternatives: &Value, exact: bool, want: &mut dyn FnMut(&str, Option<usize>) -> Option<usize>) -> Value {
    let mut result = fit.clone();
    let id_of = |alternative: &Value| alternative["id"].as_str().unwrap_or_default().to_owned();
    for list in LISTS {
        for item in result.get_mut(list).and_then(Value::as_array_mut).into_iter().flatten() {
            let Some(alternative) = item["alt_id"].as_str().and_then(|id| items(alternatives).iter().rev().find(|alternative| alternative["id"] == id)) else { continue };
            let pick = want(&id_of(alternative), chosen(item, alternative, list, exact));
            if let Some(option) = pick.and_then(|pick| complete(alternative, pick)) {
                put(item, &option, list);
            }
        }
    }
    for alternative in items(alternatives) {
        let Some(list) = alternative["list"].as_str().filter(|list| BARE.contains(list)) else { continue };
        let options = items(&alternative["options"]);
        let position = |item: &Value| options.iter().position(|option| type_of(option) == type_of(item));
        let Some(item) = result.get_mut(list).and_then(Value::as_array_mut).and_then(|held| held.iter_mut().find(|item| position(item).is_some())) else { continue };
        let Some(option) = want(&id_of(alternative), position(item)).and_then(|pick| options.get(pick)) else { continue };
        if type_of(option) == type_of(item) {
            continue;
        }
        if item.is_number() {
            *item = option["type_id"].clone();
        } else {
            item["type_id"] = option["type_id"].clone();
            item["side_effects"] = option.get("side_effects").cloned().unwrap_or_else(|| json!([]));
        }
    }
    result
}

pub(crate) fn default_fit_value(fit: &Value, alternatives: &Value) -> Value {
    if items(alternatives).is_empty() {
        return fit.clone();
    }
    choose(fit, alternatives, true, &mut |_, current| current.filter(|index| *index > 0).map(|_| 0))
}

fn read(value: Value, fallback: &Fit) -> Fit {
    serde_json::from_value(value).unwrap_or_else(|_| fallback.clone())
}

/// The fit with every first option: what the author chose. Items that are none of the options stay as they are.
pub fn default_fit(fit: &Fit, alternatives: &[Alternative]) -> Fit {
    if alternatives.is_empty() { fit.clone() } else { read(default_fit_value(&to_value(fit), &to_value(&alternatives)), fit) }
}

/// The options chosen at the moment. Alternatives whose item is none of the options are left out.
pub fn current_picks(document: &FitDocument) -> Picks {
    let (mut picks, mut mixed) = (Picks::new(), BTreeSet::new());
    choose(&to_value(&document.fit), &to_value(&document.alternatives), false, &mut |id, current| {
        match current {
            Some(index) if picks.get(id).map_or(true, |held| *held == index) => { picks.insert(id.to_owned(), index); }
            _ => { mixed.insert(id.to_owned()); }
        }
        None
    });
    picks.retain(|id, _| !mixed.contains(id));
    picks
}

/// The first option with this reason, for every alternative that has one.
pub fn picks_for(document: &FitDocument, reason: &str) -> Picks {
    document.alternatives.iter().filter_map(|alternative| {
        let index = alternative.options.iter().position(|option| option.reason.as_deref() == Some(reason))?;
        Some((alternative.id.clone(), index))
    }).collect()
}

fn with_choice(document: &FitDocument, want: &mut dyn FnMut(&str, Option<usize>) -> Option<usize>) -> FitDocument {
    let fit = choose(&to_value(&document.fit), &to_value(&document.alternatives), false, want);
    FitDocument { fit: read(fit, &document.fit), ..document.clone() }
}

/// Switches the named alternatives and leaves the others as they are.
pub fn apply_picks(document: &FitDocument, picks: &Picks) -> FitDocument {
    with_choice(document, &mut |id, _| picks.get(id).copied())
}

pub fn apply_branch(document: &FitDocument, branch_id: &str) -> Result<FitDocument, FormatError> {
    let branch = document.branches.iter().find(|branch| branch.id == branch_id)
        .ok_or_else(|| FormatError::new("BRANCH_NOT_FOUND", format!("Branch not found: {branch_id}")))?;
    let mut result = apply_picks(document, &branch.picks);
    result.active_branch = Presence::Value(branch_id.to_owned());
    Ok(result)
}

/// Keeps what is chosen now as a new set of choices.
pub fn capture_branch(document: &FitDocument, name: &str) -> FitDocument {
    let mut result = document.clone();
    result.branches.push(Branch { id: uid(), name: name.to_owned(), picks: current_picks(document), ..Branch::default() });
    result
}

/// Lets the item at `index` of `list` (`modules`, `drones`, `fighters`, `cargo`, `implants` or `boosters`) be replaced
/// by other ones. What is there now becomes the first option. `id` is the id of a new alternative.
pub fn add_alternative(document: &FitDocument, list: &str, index: usize, options: Vec<AlternativeOption>, id: Option<String>) -> Result<FitDocument, FormatError> {
    let missing = || FormatError::new("ITEM_NOT_FOUND", format!("No {list} item at index {index}"));
    let bare = BARE.contains(&list);
    if !bare && !LISTS.contains(&list) {
        return Err(missing());
    }
    let mut fit = to_value(&document.fit);
    let item = fit[list].get(index).cloned().ok_or_else(missing)?;
    let type_id = type_of(&item).map(|id| id as u64).ok_or_else(missing)?;
    let mut result = document.clone();
    let held = result.alternatives.iter().position(|candidate| {
        if bare { candidate.list.as_deref() == Some(list) && candidate.options.iter().any(|option| option.type_id == type_id) } else { item["alt_id"] == candidate.id.as_str() }
    });
    let at = held.unwrap_or_else(|| {
        let mut first = json!({ "type_id": type_id });
        let taken: &[&str] = match list { "modules" => &["charge_type_id", "mutation"], "boosters" => &["side_effects"], "implants" => &[], _ => &["quantity", "mutation"] };
        for key in taken {
            if let Some(value) = item.get(key).filter(|value| (!value.is_null() || *key == "charge_type_id") && value.as_array().map_or(true, |list| !list.is_empty())) {
                first[*key] = value.clone();
            }
        }
        result.alternatives.push(Alternative {
            id: id.unwrap_or_else(uid), list: bare.then(|| list.to_owned()), options: vec![serde_json::from_value(first).unwrap_or_default()], ..Alternative::default()
        });
        result.alternatives.len() - 1
    });
    let alternative = &mut result.alternatives[at];
    for option in options {
        // The same item may come twice, with other ammunition or another number.
        let plain = option == AlternativeOption { type_id: option.type_id, ..AlternativeOption::default() };
        if !plain || alternative.options.iter().all(|held| held.type_id != option.type_id) {
            alternative.options.push(option);
        }
    }
    if !bare {
        let alt_id = json!(alternative.id);
        fit[list][index]["alt_id"] = alt_id.clone();
        if list == "modules" && !item["group"].is_null() {
            for sibling in fit[list].as_array_mut().into_iter().flatten().filter(|sibling| sibling["group"] == item["group"]) {
                sibling["alt_id"] = alt_id.clone();
            }
        }
        result.fit = read(fit, &document.fit);
    }
    Ok(result)
}

/// Takes an option away. Where it was chosen the first one takes its place; the last option left ends the alternative.
pub fn remove_option(document: &FitDocument, alternative_id: &str, index: usize) -> FitDocument {
    let Some(at) = document.alternatives.iter().position(|candidate| candidate.id == alternative_id && index < candidate.options.len()) else { return document.clone() };
    let next = usize::from(index == 0);
    let mut result = with_choice(document, &mut |id, current| (id == alternative_id && current == Some(index)).then_some(next));
    let alternative = &mut result.alternatives[at];
    if alternative.options.len() <= 2 {
        return remove_alternative(&result, alternative_id);
    }
    // The new first option has to name what the others took over from the old one.
    if index == 0 {
        if let Some(option) = complete(&to_value(alternative), 1).and_then(|option| serde_json::from_value(option).ok()) {
            alternative.options[1] = option;
        }
    }
    alternative.options.remove(index);
    for branch in &mut result.branches {
        match branch.picks.get(alternative_id).copied() {
            Some(pick) if pick == index => { branch.picks.remove(alternative_id); }
            Some(pick) if pick > index => { branch.picks.insert(alternative_id.to_owned(), pick - 1); }
            _ => {}
        }
    }
    result
}

pub fn remove_alternative(document: &FitDocument, alternative_id: &str) -> FitDocument {
    let mut result = document.clone();
    result.alternatives.retain(|alternative| alternative.id != alternative_id);
    let forget = |held: &mut Presence<String>| if held.as_ref().is_some_and(|id| id == alternative_id) { *held = Presence::Missing };
    result.fit.modules.iter_mut().for_each(|item| forget(&mut item.alt_id));
    result.fit.drones.iter_mut().for_each(|item| forget(&mut item.alt_id));
    result.fit.fighters.iter_mut().for_each(|item| forget(&mut item.alt_id));
    result.fit.cargo.iter_mut().for_each(|item| forget(&mut item.alt_id));
    for branch in &mut result.branches {
        branch.picks.remove(alternative_id);
    }
    result
}

/// Whether something else is chosen than the active set of choices says.
pub fn branch_diverged(document: &FitDocument) -> bool {
    let Some(branch) = document.active_branch.as_ref().and_then(|active| document.branches.iter().find(|branch| branch.id == *active)) else { return false };
    let (mut diverged, mut seen) = (false, BTreeSet::new());
    choose(&to_value(&document.fit), &to_value(&document.alternatives), false, &mut |id, current| {
        seen.insert(id.to_owned());
        diverged |= branch.picks.get(id).is_some_and(|pick| Some(*pick) != current);
        None
    });
    diverged || document.alternatives.iter().any(|alternative| branch.picks.contains_key(&alternative.id) && !seen.contains(&alternative.id))
}
