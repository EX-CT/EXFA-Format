//! Sharing fits with other people: docs/sharing.md. Works on JSON values, step by step like ts/src/share.ts.
use crate::digest::{canonical_text, record_value_digest, sorted_keys, to_value};
use crate::branches::default_fit_value;
use crate::files::safe_folder;
use crate::package::{package_fit, package_folder, package_group};
use crate::places::{folder_info, in_folder};
use crate::types::{Library, Package, PackageRootKind};
use crate::util;
use crate::FormatError;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}
fn items(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn items_mut<'a>(record: &'a mut Value, key: &str) -> impl Iterator<Item = &'a mut Value> {
    record.get_mut(key).and_then(Value::as_array_mut).into_iter().flatten()
}
fn has(map: &Value, key: &str) -> bool {
    map.as_object().is_some_and(|map| map.contains_key(key))
}
fn keys(map: &Value) -> Vec<String> {
    map.as_object().map(|map| sorted_keys(map).into_iter().cloned().collect()).unwrap_or_default()
}
fn is_true(value: &Value) -> bool {
    value.as_bool() == Some(true)
}
fn remove(value: &mut Value, key: &str) {
    if let Some(map) = value.as_object_mut() {
        map.remove(key);
    }
}

// ---------------------------------------------------------------- leaving the library

/// What happens to the user's own characters when a fit is shared.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Characters {
    /// Fits refer to all skills at V.
    #[default]
    None,
    /// The skill levels go along, without name or game id.
    Skills,
}

const FIT: &[&str] = &[
    "format", "id", "name", "notes", "warning", "language", "i18n", "tags", "sde", "main", "fit", "refs", "links", "alternatives", "branches", "active_branch",
    "versions", "variants", "origin",
];
const VARIANT: &[&str] = &["id", "name", "notes", "warning", "i18n", "fit", "alternatives", "branches", "active_branch", "versions"];
const VERSION: &[&str] = &["id", "name", "at", "notes", "i18n", "fit", "alternatives", "branches"];
const FOLDER: &[&str] = &["format", "name", "notes", "order", "language", "i18n"];
const GROUP: &[&str] = &["format", "id", "name", "notes", "warning", "language", "i18n", "tags", "actors", "relations", "origin"];
const CHARACTER: &[&str] = &["id", "name", "default_level", "levels", "security_status", "alpha_clone", "builtin"];
const PATTERN: &[&str] = &["id", "name", "i18n", "em", "thermal", "kinetic", "explosive", "builtin"];
const PROFILE: &[&str] =
    &["id", "name", "i18n", "em", "thermal", "kinetic", "explosive", "signature_radius", "max_velocity", "radius", "hp", "builtin"];
const SCENARIO: &[&str] = &["id", "name", "i18n", "builtin", "target", "params", "settings"];
const REFS: &[&str] = &["character_id", "damage_pattern_id", "target_profile_id", "scenario_ids"];
const LINKS: &[&str] = &["booster_fit_ids", "projected_fits"];

fn pick(record: &Value, fields: &[&str]) -> Value {
    Value::Object(fields.iter().filter_map(|key| Some(((*key).to_owned(), record.get(key)?.clone()))).collect())
}
fn pick_all(map: &Value, fields: &[&str]) -> Value {
    Value::Object(keys(map).into_iter().map(|id| { let record = pick(&map[&id], fields); (id, record) }).collect())
}

fn pick_list(record: &mut Value, key: &str, fields: &[&str]) {
    for item in items_mut(record, key) {
        *item = pick(item, fields);
    }
}
/// Whether the fit, and the variant if one is named, is there.
fn refers_to(fits: &Value, item: &Value) -> bool {
    let id = text(&item["fit_id"]);
    has(fits, id) && (item["variant_id"].is_null() || items(&fits[id]["variants"]).iter().any(|variant| variant["id"] == item["variant_id"]))
}
fn folder_has_records(library: &Value, root: &str) -> bool {
    [&library["fits"], &library["groups"]].into_iter().filter_map(Value::as_object).flat_map(Map::values).any(|record| in_folder(text(&record["folder"]), root))
}

/// Brings a package into the form that may leave the computer (docs/sharing.md §2). A `publication` is removed.
pub fn clean_package(package: &Package, characters: Characters) -> Result<Package, FormatError> {
    let from = to_value(&package.library);
    let mut fits = pick_all(&from["fits"], FIT);
    let mut groups = pick_all(&from["groups"], GROUP);
    let mut scenarios = pick_all(&from["scenarios"], SCENARIO);
    for id in keys(&scenarios) {
        if scenarios[&id]["target"]["fit_id"].is_string() && !refers_to(&fits, &scenarios[&id]["target"]) {
            remove(&mut scenarios, &id);
        }
    }

    let mut shared = Map::new();
    let mut character_ids = HashMap::new();
    let picked = pick_all(&from["characters"], CHARACTER);
    for id in keys(&picked) {
        let mut character = picked[&id].clone();
        if is_true(&character["builtin"]) {
            shared.insert(id, character);
        } else if characters == Characters::Skills {
            let number = character_ids.len() + 1;
            let new_id = format!("character-{number}");
            character["id"] = json!(new_id);
            character["name"] = json!(format!("Character {number}"));
            shared.insert(new_id.clone(), character);
            character_ids.insert(id, new_id);
        }
    }

    let known = fits.clone();
    for id in keys(&known) {
        let document = &mut fits[&id];
        document["refs"] = pick(&document["refs"], REFS);
        document["links"] = pick(&document["links"], LINKS);
        let character = text(&document["refs"]["character_id"]).to_owned();
        document["refs"]["character_id"] = match character_ids.get(&character) {
            Some(new_id) => json!(new_id),
            None if shared.contains_key(&character) => json!(character),
            None => json!("all5"),
        };
        let kept = |list: &Value, test: &dyn Fn(&Value) -> bool| Value::Array(items(list).iter().filter(|item| test(item)).cloned().collect());
        document["refs"]["scenario_ids"] = kept(&document["refs"]["scenario_ids"], &|item| has(&scenarios, text(item)));
        document["links"]["booster_fit_ids"] = kept(&document["links"]["booster_fit_ids"], &|item| has(&known, text(item)));
        document["links"]["projected_fits"] = kept(&document["links"]["projected_fits"], &|item| refers_to(&known, item));
        document["history"] = json!([]);
        pick_list(document, "versions", VERSION);
        pick_list(document, "variants", VARIANT);
        for variant in items_mut(document, "variants") {
            pick_list(variant, "versions", VERSION);
            variant["history"] = json!([]);
        }
    }
    for id in keys(&groups) {
        let group = &groups[&id];
        if let Some(actor) = items(&group["actors"]).iter().find(|actor| !refers_to(&fits, actor)) {
            let message = format!("The group \"{}\" uses a fit that does not exist ({}).", text(&group["name"]), text(&actor["fit_id"]));
            return Err(FormatError::new("MISSING_RECORD", message));
        }
    }
    // Where things are is the user's business, unless a place is what they share.
    let mut infos = Map::new();
    if package.root.kind == PackageRootKind::Folder {
        for (map, own) in [(&mut fits, &from["fits"]), (&mut groups, &from["groups"])] {
            for id in keys(map) {
                let folder = text(&own[&id]["folder"]);
                if in_folder(folder, &package.root.id) {
                    map[&id]["folder"] = json!(safe_folder(folder));
                    if own[&id]["order"].is_number() {
                        map[&id]["order"] = own[&id]["order"].clone();
                    }
                }
            }
        }
        for folder in keys(&from["folder_info"]).into_iter().filter(|folder| in_folder(folder, &package.root.id)) {
            let key = safe_folder(&folder);
            if infos.keys().all(|held| held.to_lowercase() != key.to_lowercase()) {
                infos.insert(key, pick(&from["folder_info"][&folder], FOLDER));
            }
        }
    }
    let value = json!({
        "format": "exfa/package@1",
        "root": { "kind": package.root.kind, "id": package.root.id },
        "library": {
            "format": "exfa/library@1", "folders": [], "fits": fits, "characters": shared,
            "damage_patterns": pick_all(&from["damage_patterns"], PATTERN),
            "target_profiles": pick_all(&from["target_profiles"], PROFILE),
            "scenarios": scenarios, "fleets": {}, "groups": groups, "folder_info": infos,
        },
    });
    typed(value)
}

/// A fit, a group or everything in a collection or set (`id` is its folder), with all it needs, ready to be sent to somebody else.
pub fn share_package(library: &Library, kind: PackageRootKind, id: &str, characters: Characters) -> Result<Package, FormatError> {
    let package = match kind {
        PackageRootKind::Fit => library.fits.get(id).map(|document| package_fit(library, document)),
        PackageRootKind::Group => library.groups.get(id).map(|group| package_group(library, group)),
        PackageRootKind::Folder => Some(package_folder(library, id)).filter(|package| folder_has_records(&to_value(&package.library), id)),
    };
    let package = package.ok_or_else(|| FormatError::new("MISSING_RECORD", format!("There is nothing with the id \"{id}\".")))?;
    clean_package(&package, characters)
}

fn typed<T: serde::de::DeserializeOwned>(value: Value) -> Result<T, FormatError> {
    serde_json::from_value(value).map_err(|error| FormatError::new("WRONG_TYPE", error.to_string()))
}

// ---------------------------------------------------------------- packages from strangers

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PackageProblem {
    /// `NOT_JSON` `NOT_A_PACKAGE` `UNSUPPORTED_VERSION` `TOO_LARGE` `TOO_DEEP` `TOO_MANY` `TOO_LONG` `MISSING` `WRONG_TYPE`
    /// `BAD_ID` `ID_MISMATCH` `MISSING_RECORD` `BAD_URL`
    pub code: String,
    pub path: String,
}

impl From<PackageProblem> for FormatError {
    fn from(problem: PackageProblem) -> Self {
        let message = if problem.path.is_empty() { problem.code.clone() } else { format!("{}: {}", problem.code, problem.path) };
        FormatError::new(problem.code, message)
    }
}

pub const MAX_PACKAGE_BYTES: usize = 2 * 1024 * 1024;
const MAX_DEPTH: usize = 32;
const MAX_PROBLEMS: usize = 50;

fn good_id(id: &str) -> bool {
    !id.is_empty()
        && id.chars().count() <= 128
        && !id.chars().any(|c| c < ' ' || c == '\u{7f}')
        && !["__proto__", "constructor", "prototype"].contains(&id)
}

fn after_scheme(url: &str) -> Option<&str> {
    url.get(..8).filter(|scheme| scheme.eq_ignore_ascii_case("https://")).map(|_| &url[8..])
}
fn good_url(url: &str) -> bool {
    let Some(rest) = after_scheme(url) else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let space = |c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}' || c == '\\';
    !host.is_empty() && !host.contains('@') && !rest.contains(space)
}

fn deeper_than(value: &Value, limit: usize) -> bool {
    let mut open = vec![(value, 1)];
    while let Some((item, depth)) = open.pop() {
        let children: Vec<&Value> = match item {
            Value::Array(items) => items.iter().collect(),
            Value::Object(map) => map.values().collect(),
            _ => continue,
        };
        if depth > limit {
            return true;
        }
        open.extend(children.into_iter().map(|child| (child, depth + 1)));
    }
    false
}

#[derive(Default)]
struct Report(Vec<PackageProblem>);

impl Report {
    fn add(&mut self, code: &str, path: impl Into<String>) {
        if self.0.len() < MAX_PROBLEMS {
            self.0.push(PackageProblem { code: code.to_owned(), path: path.into() });
        }
    }
    fn wrong_unless(&mut self, fine: bool, path: &str) {
        if !fine {
            self.add("WRONG_TYPE", path);
        }
    }
    fn records(&mut self, map: &Value, id: &Value, path: impl Into<String>) {
        if id.as_str().is_some_and(|id| !has(map, id)) {
            self.add("MISSING_RECORD", path);
        }
    }
    /// `at`: where the reference to a fit is.
    fn fit(&mut self, fits: &Value, item: &Value, at: &str) {
        if !item["fit_id"].is_string() {
            return;
        }
        if !has(fits, text(&item["fit_id"])) {
            self.add("MISSING_RECORD", format!("{at}.fit_id"));
        } else if !refers_to(fits, item) {
            self.add("MISSING_RECORD", format!("{at}.variant_id"));
        }
    }
    fn urls(&mut self, holder: &Value, path: &str) {
        for key in ["url", "package_url"] {
            if holder[key].as_str().is_some_and(|url| !good_url(url)) {
                self.add("BAD_URL", format!("{path}.{key}"));
            }
        }
    }

    fn check(&mut self, shape: &Value, item: &Value, path: &str) {
        let whole = |most: f64| item.as_f64().is_some_and(|number| number.fract() == 0.0 && (0.0..=most).contains(&number));
        let inside = |key: &str| if path.is_empty() { key.to_owned() } else { format!("{path}.{key}") };
        if let Some(name) = shape.as_str() {
            match name {
                "object" => self.wrong_unless(item.is_object(), path),
                "bool" => self.wrong_unless(item.is_boolean(), path),
                "num" => self.wrong_unless(item.as_f64().is_some_and(f64::is_finite), path),
                "int" => self.wrong_unless(whole(9_007_199_254_740_991.0), path),
                "id" => match item.as_str() {
                    None => self.add("WRONG_TYPE", path),
                    Some(id) if !good_id(id) => self.add("BAD_ID", path),
                    Some(_) => {}
                },
                _ => {}
            }
            return;
        }
        let Some((kind, rule)) = shape.as_object().and_then(|shape| shape.iter().next()) else { return };
        match kind.as_str() {
            "text" => match item.as_str() {
                None => self.add("WRONG_TYPE", path),
                Some(value) if value.chars().count() as u64 > rule.as_u64().unwrap_or(0) => self.add("TOO_LONG", path),
                Some(_) => {}
            },
            "level" => self.wrong_unless(whole(rule.as_f64().unwrap_or(0.0)), path),
            "enum" => self.wrong_unless(item.is_string() && items(rule).contains(item), path),
            "list" => {
                let Some(list) = item.as_array() else { return self.add("WRONG_TYPE", path) };
                if list.len() as u64 > rule[1].as_u64().unwrap_or(0) {
                    return self.add("TOO_MANY", path);
                }
                for (index, entry) in list.iter().enumerate() {
                    self.check(&rule[0], entry, &format!("{path}[{index}]"));
                }
            }
            "fields" => {
                if !item.is_object() {
                    return self.add("WRONG_TYPE", path);
                }
                for field in keys(rule) {
                    let key = field.trim_end_matches('?');
                    match &item[key] {
                        Value::Null if key == field => self.add("MISSING", inside(key)),
                        Value::Null => {}
                        member => self.check(&rule[&field], member, &inside(key)),
                    }
                }
            }
            _ => {
                if !item.is_object() {
                    return self.add("WRONG_TYPE", path);
                }
                let names = keys(item);
                if names.len() as u64 > rule[1].as_u64().unwrap_or(0) {
                    return self.add("TOO_MANY", path);
                }
                for key in names {
                    if !good_id(&key) {
                        self.add("BAD_ID", path);
                        continue;
                    }
                    self.check(&rule[0], &item[&key], &inside(&key));
                    if kind == "records" && item[&key]["id"].as_str().is_some_and(|id| id != key) {
                        self.add("ID_MISMATCH", inside(&key));
                    }
                }
            }
        }
    }
}

/// What keeps a package from being used (docs/sharing.md §7); an empty list means it is fine.
pub fn check_package(value: &Value) -> Vec<PackageProblem> {
    let mut report = Report::default();
    match value["format"].as_str() {
        Some("exfa/package@1") if deeper_than(value, MAX_DEPTH) => report.add("TOO_DEEP", ""),
        Some("exfa/package@1") => {
            static SHAPE: OnceLock<Value> = OnceLock::new();
            let shape = SHAPE.get_or_init(|| serde_json::from_str(include_str!("package-shape.json")).expect("package-shape.json is valid"));
            report.check(shape, value, "");
        }
        Some(format) if format.starts_with("exfa/package@") => report.add("UNSUPPORTED_VERSION", "format"),
        _ => report.add("NOT_A_PACKAGE", ""),
    }
    if !report.0.is_empty() {
        return report.0;
    }

    let library = &value["library"];
    let (fits, groups, scenarios) = (&library["fits"], &library["groups"], &library["scenarios"]);
    match (value["root"]["kind"].as_str(), &value["root"]["id"]) {
        (Some("folder"), id) if folder_has_records(library, text(id)) => {}
        (Some("folder"), _) => report.add("MISSING_RECORD", "root.id"),
        (Some("fit"), id) => report.records(fits, id, "root.id"),
        (_, id) => report.records(groups, id, "root.id"),
    }
    for id in keys(fits) {
        let (document, path) = (&fits[&id], format!("library.fits.{id}"));
        for (index, item) in items(&document["refs"]["scenario_ids"]).iter().enumerate() {
            report.records(scenarios, item, format!("{path}.refs.scenario_ids[{index}]"));
        }
        for (index, item) in items(&document["links"]["booster_fit_ids"]).iter().enumerate() {
            report.records(fits, item, format!("{path}.links.booster_fit_ids[{index}]"));
        }
        for (index, item) in items(&document["links"]["projected_fits"]).iter().enumerate() {
            report.fit(fits, item, &format!("{path}.links.projected_fits[{index}]"));
        }
        report.urls(&document["origin"], &format!("{path}.origin"));
    }
    for id in keys(groups) {
        let path = format!("library.groups.{id}");
        for (index, item) in items(&groups[&id]["actors"]).iter().enumerate() {
            report.fit(fits, item, &format!("{path}.actors[{index}]"));
        }
        report.urls(&groups[&id]["origin"], &format!("{path}.origin"));
    }
    for id in keys(scenarios) {
        let (target, path) = (&scenarios[&id]["target"], format!("library.scenarios.{id}.target"));
        if ["profile_id", "fit_id", "profile"].iter().all(|key| target[*key].is_null()) {
            report.add("MISSING", path.clone());
        }
        report.fit(fits, target, &path);
    }
    let publication = &value["publication"];
    if publication.is_object() {
        report.wrong_unless(publication["revision"].as_f64().is_some_and(|revision| revision >= 1.0), "publication.revision");
        report.urls(publication, "publication");
    }
    report.0
}

/// JavaScript has one kind of number; `587.0` has to be readable as a type id.
fn whole_numbers(value: &mut Value) {
    match value {
        Value::Number(number) if number.is_f64() => {
            if let Some(float) = number.as_f64().filter(|float| float.fract() == 0.0 && float.abs() <= 9_007_199_254_740_991.0) {
                *value = json!(float as i64);
            }
        }
        Value::Array(items) => items.iter_mut().for_each(whole_numbers),
        Value::Object(map) => map.values_mut().for_each(whole_numbers),
        _ => {}
    }
}

/// Reads and checks the text of a package file.
pub fn parse_package(text: &str) -> Result<Package, FormatError> {
    if text.len() > MAX_PACKAGE_BYTES {
        return Err(FormatError::new("TOO_LARGE", "TOO_LARGE"));
    }
    let mut value: Value =
        serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|error| FormatError::new("NOT_JSON", error.to_string()))?;
    if let Some(problem) = check_package(&value).into_iter().next() {
        return Err(problem.into());
    }
    whole_numbers(&mut value);
    typed(value)
}

// ---------------------------------------------------------------- entering a library

pub struct InstallOptions {
    /// Time of installation, RFC 3339.
    pub now: String,
    pub new_id: Box<dyn FnMut() -> String>,
}

impl InstallOptions {
    pub fn now() -> Self {
        Self { now: util::now(), new_id: Box::new(util::uid) }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct InstalledRecord {
    pub kind: PackageRootKind,
    pub id: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct InstallResult {
    pub root: InstalledRecord,
    pub added: Vec<InstalledRecord>,
    pub updated: Vec<InstalledRecord>,
    pub unchanged: Vec<InstalledRecord>,
    /// Installed before and changed by the user since: left alone, the new version is among `added`.
    pub kept: Vec<InstalledRecord>,
}

const MAX_HISTORY: usize = 50;

/// Scheme, host and port of a site; publication ids are unique per site.
fn site_of(url: &Value) -> String {
    let Some(rest) = after_scheme(text(url)) else { return String::new() };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default().to_lowercase();
    host.strip_suffix(":443").unwrap_or(&host).to_owned()
}

/// The present fit of a main or variant goes into the history of its new state, if that is another fit.
fn carry_history(from: &Value, to: &mut Value, now: &str) {
    let fit = |record: &Value| canonical_text(&default_fit_value(&record["fit"], &record["alternatives"]));
    let mut history = items(&from["history"]).to_vec();
    if fit(from) != fit(to) {
        history.push(json!({ "at": now, "fit": from["fit"] }));
        history.drain(..history.len().saturating_sub(MAX_HISTORY));
    }
    to["history"] = json!(history);
}

fn content_of(record: &Value) -> String {
    let mut record = record.clone();
    remove(&mut record, "id");
    remove(&mut record, "builtin");
    canonical_text(&record)
}

#[derive(Clone)]
struct Plan {
    map: &'static str,
    from: String,
    id: String,
    mine: bool,
}

struct Installer<'a> {
    library: Value,
    source: Value,
    plans: Vec<Plan>,
    fresh: HashMap<(&'static str, String), String>,
    /// Records of `library` that are new or different.
    written: Vec<(&'static str, String)>,
    new_id: &'a mut dyn FnMut() -> String,
}

fn kind_of(map: &str) -> PackageRootKind {
    if map == "fits" { PackageRootKind::Fit } else { PackageRootKind::Group }
}

impl Installer<'_> {
    fn unused(&mut self, map: &str) -> String {
        loop {
            let id = (self.new_id)();
            if !has(&self.library[map], &id) {
                return id;
            }
        }
    }

    fn put(&mut self, map: &'static str, id: &str, record: Value) {
        self.library[map][id] = record;
        self.written.push((map, id.to_owned()));
    }

    fn place(&self, map: &str, from: &Value) -> Value {
        let from = text(from);
        json!(self.plans.iter().find(|plan| plan.map == map && plan.from == from).map_or(from, |plan| plan.id.as_str()))
    }

    /// The local id for a shared record: the local one if it is the same, else a new one.
    fn shared(&mut self, kind: &'static str, id: &Value, add: bool) -> Value {
        let name = text(id).to_owned();
        if is_true(&self.library[kind][&name]["builtin"]) || !has(&self.source[kind], &name) {
            return id.clone();
        }
        let mut record = self.source[kind][&name].clone();
        remove(&mut record, "builtin");
        if kind == "scenarios" {
            if record["target"]["profile_id"].is_string() {
                record["target"]["profile_id"] = self.shared("target_profiles", &record["target"]["profile_id"].clone(), add);
            }
            if record["target"]["fit_id"].is_string() {
                record["target"]["fit_id"] = self.place("fits", &record["target"]["fit_id"]);
            }
        }
        let content = content_of(&record);
        if let Some(same) = keys(&self.library[kind]).into_iter().find(|key| content_of(&self.library[kind][key]) == content) {
            return json!(same);
        }
        let new_id = match self.fresh.get(&(kind, name.clone())) {
            Some(id) => id.clone(),
            None => {
                let id = self.unused(kind);
                self.fresh.insert((kind, name), id.clone());
                id
            }
        };
        record["id"] = json!(new_id);
        if add {
            self.put(kind, &new_id, record);
        }
        json!(new_id)
    }

    /// The record of the package with the ids it gets in the library.
    fn moved(&mut self, plan: &Plan, add: bool) -> Value {
        let mut record = self.source[plan.map][&plan.from].clone();
        record["id"] = json!(plan.id);
        if plan.map == "groups" {
            for actor in record["actors"].as_array_mut().into_iter().flatten() {
                actor["fit_id"] = self.place("fits", &actor["fit_id"]);
            }
            return record;
        }
        remove(&mut record, "relations");
        // The character of an installed fit is the user's choice.
        let mine = if plan.mine { self.library["fits"][&plan.id]["refs"]["character_id"].clone() } else { Value::Null };
        record["refs"]["character_id"] =
            if mine.is_null() { self.shared("characters", &record["refs"]["character_id"].clone(), add) } else { mine };
        record["refs"]["damage_pattern_id"] = self.shared("damage_patterns", &record["refs"]["damage_pattern_id"].clone(), add);
        record["refs"]["target_profile_id"] = self.shared("target_profiles", &record["refs"]["target_profile_id"].clone(), add);
        let scenarios = items(&record["refs"]["scenario_ids"]).to_vec();
        record["refs"]["scenario_ids"] = scenarios.iter().map(|id| self.shared("scenarios", id, add)).collect();
        record["links"]["booster_fit_ids"] = items(&record["links"]["booster_fit_ids"]).iter().map(|id| self.place("fits", id)).collect();
        for link in record["links"]["projected_fits"].as_array_mut().into_iter().flatten() {
            link["fit_id"] = self.place("fits", &link["fit_id"]);
        }
        record
    }

    fn mine(&self, plan: &Plan) -> &Value {
        &self.library[plan.map][&plan.id]
    }

    /// Records of a publication that the user changed, and those that use one of them.
    fn touched(&self, publication: &Value, site: &str) -> HashSet<(&'static str, String)> {
        let mut records = Vec::new();
        for map in ["fits", "groups"] {
            for id in keys(&self.library[map]) {
                let origin = &self.library[map][&id]["origin"];
                if origin["publication"] == publication["id"] && site_of(&origin["url"]) == site {
                    records.push((map, id));
                }
            }
        }
        let uses = |map: &str, id: &str| -> Vec<String> {
            let record = &self.library[map][id];
            let fit_ids = |list: &Value| items(list).iter().map(|item| text(&item["fit_id"]).to_owned()).collect::<Vec<_>>();
            if map == "groups" {
                return fit_ids(&record["actors"]);
            }
            let mut ids = fit_ids(&record["links"]["projected_fits"]);
            ids.extend(items(&record["links"]["booster_fit_ids"]).iter().map(|id| text(id).to_owned()));
            ids.extend(
                items(&record["refs"]["scenario_ids"]).iter()
                    .map(|id| text(&self.library["scenarios"][text(id)]["target"]["fit_id"]).to_owned()),
            );
            ids
        };
        let mut touched: HashSet<(&'static str, String)> = records.iter()
            .filter(|(map, id)| { let record = &self.library[*map][id]; json!(record_value_digest(record)) != record["origin"]["digest"] })
            .cloned().collect();
        loop {
            let size = touched.len();
            for (map, id) in &records {
                if uses(map, id).into_iter().any(|fit| touched.contains(&("fits", fit))) {
                    touched.insert((*map, id.clone()));
                }
            }
            if touched.len() == size {
                return touched;
            }
        }
    }
}

/// Adds a package to a library without touching anything the user made (docs/sharing.md §6).
pub fn install_package(library: &mut Library, package: &Package, options: &mut InstallOptions) -> Result<InstallResult, FormatError> {
    let package_value = to_value(package);
    if let Some(problem) = check_package(&package_value).into_iter().next() {
        return Err(problem.into());
    }
    let publication = &package_value["publication"];
    let published = publication.is_object();
    let mut state = Installer {
        library: to_value(library), source: package_value["library"].clone(), plans: Vec::new(), fresh: HashMap::new(), written: Vec::new(),
        new_id: &mut *options.new_id,
    };

    // Where every fit and group of the package goes.
    let mut kept = Vec::new();
    let site = site_of(&publication["url"]);
    let touched = if published { state.touched(publication, &site) } else { HashSet::new() };
    for map in ["fits", "groups"] {
        for from in keys(&state.source[map]) {
            if !published {
                let mine = has(&state.library[map], &from);
                state.plans.push(Plan { map, id: from.clone(), from, mine });
                continue;
            }
            let records = &state.library[map];
            let installed: Vec<String> = keys(records).into_iter().filter(|id| {
                let origin = &records[id]["origin"];
                origin["publication"] == publication["id"] && origin["record"] == json!(from) && site_of(&origin["url"]) == site
            }).collect();
            let mut mine: Option<&String> = None;
            for id in installed.iter().filter(|id| !touched.contains(&(map, (*id).clone()))) {
                let revision = |id: &String| records[id]["origin"]["revision"].as_u64();
                if mine.map_or(true, |best| revision(best) < revision(id)) {
                    mine = Some(id);
                }
            }
            let mine = mine.cloned();
            if mine.is_none() {
                kept.extend(installed.into_iter().map(|id| InstalledRecord { kind: kind_of(map), id }));
            }
            let plan = Plan { map, from, mine: mine.is_some(), id: match mine { Some(id) => id, None => state.unused(map) } };
            state.plans.push(plan);
        }
    }

    // A file without publication: only records with the same id and content count as already there. Giving one a new id
    // changes what refers to it, so this repeats until nothing changes.
    let mut again = !published;
    while again {
        again = false;
        for index in 0..state.plans.len() {
            let plan = state.plans[index].clone();
            if !plan.mine || record_value_digest(&state.moved(&plan, false)) == record_value_digest(state.mine(&plan)) {
                continue;
            }
            let id = state.unused(plan.map);
            state.plans[index].mine = false;
            state.plans[index].id = id;
            again = true;
        }
    }

    let folder_root = package.root.kind == PackageRootKind::Folder;
    let root_id = match package.root.kind {
        PackageRootKind::Folder => json!(safe_folder(&package.root.id)),
        PackageRootKind::Fit => state.place("fits", &json!(package.root.id)),
        PackageRootKind::Group => state.place("groups", &json!(package.root.id)),
    };
    let root = InstalledRecord { kind: package.root.kind.clone(), id: text(&root_id).to_owned() };
    let mut result = InstallResult { root, added: Vec::new(), updated: Vec::new(), unchanged: Vec::new(), kept };
    for plan in state.plans.clone() {
        let entry = InstalledRecord { kind: kind_of(plan.map), id: plan.id.clone() };
        let origin = |record: &Value| {
            let mut origin = json!({
                "publication": publication["id"], "revision": publication["revision"], "record": plan.from, "digest": record_value_digest(record),
            });
            for key in ["url", "package_url"] {
                if !text(&publication[key]).is_empty() {
                    origin[key] = publication[key].clone();
                }
            }
            origin
        };
        let mine = if plan.mine { Some(state.mine(&plan).clone()) } else { None };
        if let Some(mut mine) = mine.clone() {
            if record_value_digest(&state.moved(&plan, false)) == record_value_digest(&mine) {
                if published {
                    mine["origin"] = origin(&mine);
                    state.put(plan.map, &plan.id, mine);
                }
                result.unchanged.push(entry);
                continue;
            }
        }
        let mut record = state.moved(&plan, true);
        let folder = if folder_root { safe_folder(text(&record["folder"])) } else { String::new() };
        remove(&mut record, "folder");
        if folder.is_empty() {
            remove(&mut record, "order");
        } else {
            record["folder"] = json!(folder);
        }
        if plan.map == "fits" {
            record["history"] = json!([]);
            for variant in items_mut(&mut record, "variants") {
                variant["history"] = json!([]);
            }
            remove(&mut record, "ui");
        }
        record["created"] = json!(options.now);
        record["modified"] = json!(options.now);
        if let Some(mine) = &mine {
            for key in ["folder", "order", "created", "ui"] {
                match mine.get(key) {
                    Some(value) => record[key] = value.clone(),
                    None => remove(&mut record, key),
                }
            }
            let mut tags: Vec<Value> = Vec::new();
            for tag in items(&mine["tags"]).iter().chain(items(&record["tags"])) {
                if !tags.contains(tag) {
                    tags.push(tag.clone());
                }
            }
            if !tags.is_empty() {
                record["tags"] = json!(tags);
            }
            if plan.map == "fits" {
                carry_history(mine, &mut record, &options.now);
                for variant in items_mut(&mut record, "variants") {
                    if let Some(held) = items(&mine["variants"]).iter().find(|held| held["id"] == variant["id"]) {
                        carry_history(held, variant, &options.now);
                    }
                }
                if let Some(relations) = mine.get("relations") {
                    record["relations"] = relations.clone();
                }
            }
        }
        if published {
            record["origin"] = origin(&record);
        }
        state.put(plan.map, &plan.id, record);
        if mine.is_some() { &mut result.updated } else { &mut result.added }.push(entry);
    }

    // Read everything back before the library changes, so that it changes completely or not at all.
    let mut next = Library::default();
    for (map, id) in state.written {
        let record = state.library[map][&id].clone();
        match map {
            "fits" => { next.fits.insert(id, typed(record)?); }
            "groups" => { next.groups.insert(id, typed(record)?); }
            "characters" => { next.characters.insert(id, typed(record)?); }
            "damage_patterns" => { next.damage_patterns.insert(id, typed(record)?); }
            "target_profiles" => { next.target_profiles.insert(id, typed(record)?); }
            _ => { next.scenarios.insert(id, typed(record)?); }
        }
    }
    library.fits.extend(next.fits);
    library.groups.extend(next.groups);
    library.characters.extend(next.characters);
    library.damage_patterns.extend(next.damage_patterns);
    library.target_profiles.extend(next.target_profiles);
    library.scenarios.extend(next.scenarios);
    if folder_root {
        for (folder, info) in package.library.folder_info.iter().filter(|(folder, _)| in_folder(folder, &package.root.id)) {
            if folder_info(library, folder).is_none() {
                library.folder_info.insert(safe_folder(folder), info.clone());
            }
        }
    }
    Ok(result)
}
