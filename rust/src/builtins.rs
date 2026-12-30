use crate::types::{Character, DamagePattern, Library, Scenario, TargetProfile};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// The records whose ids mean the same everywhere (docs/levels.md §7).
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Builtins {
    pub characters: BTreeMap<String, Character>,
    pub damage_patterns: BTreeMap<String, DamagePattern>,
    pub target_profiles: BTreeMap<String, TargetProfile>,
    pub scenarios: BTreeMap<String, Scenario>,
}

pub fn builtins() -> &'static Builtins {
    static BUILTINS: OnceLock<Builtins> = OnceLock::new();
    BUILTINS.get_or_init(|| serde_json::from_str(include_str!("builtins.json")).expect("builtins.json is valid"))
}

/// Adds the built-in records that are not there yet; a library folder leaves them out.
pub fn add_builtins(library: &mut Library) {
    fn add<T: Clone>(records: &mut BTreeMap<String, T>, known: &BTreeMap<String, T>) {
        for (id, record) in known {
            records.entry(id.clone()).or_insert_with(|| record.clone());
        }
    }
    let known = builtins();
    add(&mut library.characters, &known.characters);
    add(&mut library.damage_patterns, &known.damage_patterns);
    add(&mut library.target_profiles, &known.target_profiles);
    add(&mut library.scenarios, &known.scenarios);
}
