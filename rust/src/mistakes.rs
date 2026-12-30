//! What an author probably did not mean (docs/levels.md §8). Works on JSON values, step by step like ts/src/mistakes.ts.
use crate::builtins::builtins;
use crate::digest::{sorted_keys, to_value};
use crate::types::Library;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Mistake {
    /// `NO_NAME` `NO_ITEM` `BAD_QUANTITY` `DUPLICATE_ID` `UNKNOWN_ALTERNATIVE` `TOO_FEW_OPTIONS` `BAD_PICK` `UNKNOWN_BRANCH`
    /// `MISSING_RECORD` `BAD_LANGUAGE`
    pub code: String,
    pub path: String,
}

fn items(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn keys(value: &Value) -> Vec<&String> {
    value.as_object().map(|map| sorted_keys(map).into_iter().collect()).unwrap_or_default()
}
fn has(map: &Value, id: &str) -> bool {
    map.as_object().is_some_and(|map| map.contains_key(id))
}

/// `cn` and `jp` are countries; the languages are `zh` and `ja`.
fn good_language(tag: &str) -> bool {
    let mut parts = tag.split('-');
    let first = parts.next().unwrap_or_default().to_ascii_lowercase();
    (2..=3).contains(&first.len()) && first.chars().all(|c| c.is_ascii_lowercase()) && first != "cn" && first != "jp"
        && parts.all(|part| (1..=8).contains(&part.len()) && part.chars().all(|c| c.is_ascii_alphanumeric()))
}

struct Finder {
    library: Value,
    found: Vec<Mistake>,
}

impl Finder {
    fn report(&mut self, code: &str, path: String) {
        self.found.push(Mistake { code: code.to_owned(), path });
    }
    fn name(&mut self, record: &Value, path: &str) {
        if record["name"].as_str().map_or(true, |name| name.trim().is_empty()) {
            self.report("NO_NAME", format!("{path}.name"));
        }
    }
    fn item(&mut self, type_id: &Value, path: String) {
        if type_id.as_f64().map_or(true, |id| id < 1.0) {
            self.report("NO_ITEM", path);
        }
    }
    fn count(&mut self, value: &Value, path: String) {
        if value.as_f64().map_or(true, |count| count < 1.0 || count.fract() != 0.0) {
            self.report("BAD_QUANTITY", path);
        }
    }
    fn unique(&mut self, list: &Value, path: &str, ids: &mut HashSet<String>) {
        for (index, entry) in items(list).iter().enumerate() {
            if entry["id"].as_str().is_some_and(|id| !ids.insert(id.to_owned())) {
                self.report("DUPLICATE_ID", format!("{path}[{index}].id"));
            }
        }
    }
    fn ids(&mut self, list: &Value, path: &str) -> HashSet<String> {
        let mut ids = HashSet::new();
        self.unique(list, path, &mut ids);
        ids
    }

    /// `i18n` and `language` of the value and everything in it; `ui` and old states are not for reading.
    fn languages(&mut self, value: &Value, path: &str) {
        for (index, entry) in items(value).iter().enumerate() {
            self.languages(entry, &format!("{path}[{index}]"));
        }
        if value["language"].as_str().is_some_and(|tag| !good_language(tag)) {
            self.report("BAD_LANGUAGE", format!("{path}.language"));
        }
        for key in keys(value) {
            match key.as_str() {
                "i18n" => {
                    for tag in keys(&value["i18n"]) {
                        if !good_language(tag) {
                            self.report("BAD_LANGUAGE", format!("{path}.i18n.{tag}"));
                        }
                    }
                }
                "ui" | "history" => {}
                _ => self.languages(&value[key], &format!("{path}.{key}")),
            }
        }
    }

    fn fit_exists(&mut self, reference: &Value, path: String) {
        let fit = &self.library["fits"][reference["fit_id"].as_str().unwrap_or_default()];
        if fit.is_null() {
            self.report("MISSING_RECORD", format!("{path}.fit_id"));
        } else if !reference["variant_id"].is_null() && !items(&fit["variants"]).iter().any(|variant| variant["id"] == reference["variant_id"]) {
            self.report("MISSING_RECORD", format!("{path}.variant_id"));
        }
    }

    /// The fit, alternatives and named choices of a main, variant or version.
    fn contents(&mut self, record: &Value, path: &str) {
        let (fit, alternatives) = (&record["fit"], &record["alternatives"]);
        self.item(&fit["ship"]["type_id"], format!("{path}.fit.ship.type_id"));
        let known = self.ids(alternatives, &format!("{path}.alternatives"));
        let mut ids = HashSet::new();
        for list in ["modules", "drones", "fighters", "cargo"] {
            self.unique(&fit[list], &format!("{path}.fit.{list}"), &mut ids);
            for (index, entry) in items(&fit[list]).iter().enumerate() {
                let at = format!("{path}.fit.{list}[{index}]");
                self.item(&entry["type_id"], format!("{at}.type_id"));
                if list != "modules" {
                    self.count(&entry["quantity"], format!("{at}.quantity"));
                }
                if list == "drones" && entry["active"].as_f64() > entry["quantity"].as_f64() {
                    self.report("BAD_QUANTITY", format!("{at}.active"));
                }
                if entry["alt_id"].as_str().is_some_and(|id| !known.contains(id)) {
                    self.report("UNKNOWN_ALTERNATIVE", format!("{at}.alt_id"));
                }
            }
        }
        for (index, implant) in items(&fit["implants"]).iter().enumerate() {
            self.item(implant, format!("{path}.fit.implants[{index}]"));
        }
        for (index, booster) in items(&fit["boosters"]).iter().enumerate() {
            self.item(&booster["type_id"], format!("{path}.fit.boosters[{index}].type_id"));
        }
        for (index, alternative) in items(alternatives).iter().enumerate() {
            let at = format!("{path}.alternatives[{index}].options");
            let options = items(&alternative["options"]);
            if options.len() < 2 {
                self.report("TOO_FEW_OPTIONS", at.clone());
            }
            for (position, option) in options.iter().enumerate() {
                self.item(&option["type_id"], format!("{at}[{position}].type_id"));
                if !option["quantity"].is_null() {
                    self.count(&option["quantity"], format!("{at}[{position}].quantity"));
                }
            }
        }
        let sets = self.ids(&record["branches"], &format!("{path}.branches"));
        for (index, branch) in items(&record["branches"]).iter().enumerate() {
            let at = format!("{path}.branches[{index}]");
            self.name(branch, &at);
            for id in keys(&branch["picks"]) {
                let options = items(alternatives).iter().find(|alternative| alternative["id"] == **id).map_or(0, |alternative| items(&alternative["options"]).len());
                if branch["picks"][id].as_u64().map_or(true, |position| position >= options as u64) {
                    self.report("BAD_PICK", format!("{at}.picks.{id}"));
                }
            }
        }
        if record["active_branch"].as_str().is_some_and(|id| !sets.contains(id)) {
            self.report("UNKNOWN_BRANCH", format!("{path}.active_branch"));
        }
    }

    fn versions(&mut self, list: &Value, path: &str) {
        self.unique(list, &format!("{path}.versions"), &mut HashSet::new());
        for (index, version) in items(list).iter().enumerate() {
            let at = format!("{path}.versions[{index}]");
            self.name(version, &at);
            self.contents(version, &at);
        }
    }

    fn fit(&mut self, document: &Value, path: &str) {
        self.name(document, path);
        self.contents(document, path);
        self.versions(&document["versions"], path);
        self.ids(&document["variants"], &format!("{path}.variants"));
        for (index, variant) in items(&document["variants"]).iter().enumerate() {
            let at = format!("{path}.variants[{index}]");
            self.name(variant, &at);
            self.contents(variant, &at);
            self.versions(&variant["versions"], &at);
        }
        self.ids(&document["relations"], &format!("{path}.relations"));
        let (refs, links, known) = (&document["refs"], &document["links"], builtins());
        for (key, kind, builtin) in [
            ("character_id", "characters", known.characters.contains_key(refs["character_id"].as_str().unwrap_or_default())),
            ("damage_pattern_id", "damage_patterns", known.damage_patterns.contains_key(refs["damage_pattern_id"].as_str().unwrap_or_default())),
            ("target_profile_id", "target_profiles", known.target_profiles.contains_key(refs["target_profile_id"].as_str().unwrap_or_default())),
        ] {
            let id = refs[key].as_str().unwrap_or_default();
            // `sde:…` and `pyfa:…` are presets that programs bring along.
            if !id.is_empty() && !builtin && !id.contains(':') && !has(&self.library[kind], id) {
                self.report("MISSING_RECORD", format!("{path}.refs.{key}"));
            }
        }
        for (index, id) in items(&refs["scenario_ids"]).iter().filter_map(Value::as_str).enumerate() {
            if !has(&self.library["scenarios"], id) && !known.scenarios.contains_key(id) {
                self.report("MISSING_RECORD", format!("{path}.refs.scenario_ids[{index}]"));
            }
        }
        for (index, id) in items(&links["booster_fit_ids"]).iter().filter_map(Value::as_str).enumerate() {
            if !has(&self.library["fits"], id) {
                self.report("MISSING_RECORD", format!("{path}.links.booster_fit_ids[{index}]"));
            }
        }
        for (index, link) in items(&links["projected_fits"]).iter().enumerate() {
            self.fit_exists(link, format!("{path}.links.projected_fits[{index}]"));
        }
        self.languages(document, path);
    }

    fn group(&mut self, group: &Value, path: &str) {
        self.name(group, path);
        let actors = self.ids(&group["actors"], &format!("{path}.actors"));
        for (index, actor) in items(&group["actors"]).iter().enumerate() {
            if !actor["count"].is_null() {
                self.count(&actor["count"], format!("{path}.actors[{index}].count"));
            }
            self.fit_exists(actor, format!("{path}.actors[{index}]"));
        }
        self.ids(&group["relations"], &format!("{path}.relations"));
        let missing = |id: &Value| id.as_str().map_or(true, |id| !actors.contains(id));
        for (index, relation) in items(&group["relations"]).iter().enumerate() {
            if missing(&relation["source"]) {
                self.report("MISSING_RECORD", format!("{path}.relations[{index}].source"));
            }
            for (position, _) in items(&relation["targets"]).iter().enumerate().filter(|(_, target)| missing(target)) {
                self.report("MISSING_RECORD", format!("{path}.relations[{index}].targets[{position}]"));
            }
        }
        self.languages(group, path);
    }
}

/// Mistakes in the fits, groups and folder descriptions of a library or package. Nothing refuses a file because of them:
/// show them to whoever writes the fit.
pub fn find_mistakes(library: &Library) -> Vec<Mistake> {
    let value = to_value(library);
    let mut finder = Finder { library: value.clone(), found: Vec::new() };
    for id in keys(&value["fits"]) {
        finder.fit(&value["fits"][id], &format!("fits.{id}"));
    }
    for id in keys(&value["groups"]) {
        finder.group(&value["groups"][id], &format!("groups.{id}"));
    }
    for kind in ["folder_info", "characters", "damage_patterns", "target_profiles", "scenarios"] {
        for id in keys(&value[kind]) {
            finder.languages(&value[kind][id], &format!("{kind}.{id}"));
        }
    }
    finder.found
}
