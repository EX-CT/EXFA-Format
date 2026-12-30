use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq)]
pub enum Presence<T> {
    Missing,
    Null,
    Value(T),
}

impl<T> Default for Presence<T> {
    fn default() -> Self {
        Self::Missing
    }
}

impl<T> Presence<T> {
    pub fn is_missing(&self) -> bool {
        matches!(self, Self::Missing)
    }

    pub fn as_ref(&self) -> Option<&T> {
        match self {
            Self::Value(value) => Some(value),
            Self::Missing | Self::Null => None,
        }
    }
}

impl<T: Serialize> Serialize for Presence<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Missing | Self::Null => serializer.serialize_none(),
            Self::Value(value) => value.serialize(serializer),
        }
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Presence<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Ok(match Option::<T>::deserialize(deserializer)? {
            Some(value) => Self::Value(value),
            None => Self::Null,
        })
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Slot {
    High,
    Mid,
    Low,
    Rig,
    Subsystem,
    Service,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ModState {
    Offline,
    Online,
    Active,
    Overheated,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Security {
    Hisec,
    Lowsec,
    Nullsec,
    Wspace,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct SdeRef {
    pub build: u64,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub dataset_revision: Presence<i64>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Mutation {
    pub base_type_id: u64,
    pub mutaplasmid_type_id: u64,
    #[serde(default)]
    pub attributes: BTreeMap<String, f64>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Ship {
    pub type_id: u64,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub mode_type_id: Presence<u64>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitModule {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub type_id: u64,
    pub slot: Option<Slot>,
    pub state: Option<ModState>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub charge_type_id: Presence<u64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub mutation: Presence<Mutation>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub spool: Presence<f64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub group: Presence<i64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub alt_id: Presence<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitDrone {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub type_id: u64,
    pub quantity: u64,
    pub active: u64,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub mutation: Presence<Mutation>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub alt_id: Presence<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitFighter {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub type_id: u64,
    pub quantity: u64,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub abilities: Presence<Vec<i64>>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub alt_id: Presence<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitCargo {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub type_id: u64,
    pub quantity: u64,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub alt_id: Presence<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct ProjectedItem {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub type_id: Option<u64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub state: Presence<ModState>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub charge_type_id: Presence<u64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub quantity: Presence<u64>,
    pub amount: f64,
    pub distance_m: Option<f64>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FleetBuff {
    pub buff_id: i64,
    pub value: f64,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Environment {
    #[serde(default)]
    pub effect_type_ids: Vec<u64>,
    #[serde(default)]
    pub system_security: Option<Security>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Override {
    pub type_id: u64,
    pub attribute_id: i64,
    pub value: f64,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct FitOptions {
    #[serde(default)]
    pub factor_reload: bool,
    #[serde(default = "default_spool")]
    pub spool: f64,
    #[serde(default = "default_rah")]
    pub rah: String,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

impl Default for FitOptions {
    fn default() -> Self {
        Self { factor_reload: false, spool: 1.0, rah: default_rah(), extra: BTreeMap::new() }
    }
}

fn default_spool() -> f64 {
    1.0
}
fn default_rah() -> String {
    "adapt".to_owned()
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Fit {
    #[serde(default)]
    pub ship: Ship,
    #[serde(default)]
    pub modules: Vec<FitModule>,
    #[serde(default)]
    pub drones: Vec<FitDrone>,
    #[serde(default)]
    pub fighters: Vec<FitFighter>,
    #[serde(default)]
    pub implants: Vec<u64>,
    #[serde(default)]
    pub boosters: Vec<Value>,
    #[serde(default)]
    pub cargo: Vec<FitCargo>,
    #[serde(default)]
    pub projected: Vec<ProjectedItem>,
    #[serde(default)]
    pub fleet_buffs: Vec<FleetBuff>,
    #[serde(default)]
    pub environment: Environment,
    #[serde(default)]
    pub overrides: Vec<Override>,
    #[serde(default)]
    pub options: FitOptions,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// The author's texts in other languages: BCP 47 tag -> `name`, `notes`, `warning`, `note`, `label`, `role`, `tag_names` (docs/levels.md §6).
pub type Translations = BTreeMap<String, BTreeMap<String, Value>>;

/// What an option leaves out is as in the first option; `mutation` and `side_effects` are not.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct AlternativeOption {
    pub type_id: u64,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub charge_type_id: Presence<u64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub quantity: Presence<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<ModState>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub mutation: Presence<Mutation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_effects: Option<Vec<i64>>,
    /// Why one would switch to it: `budget`, `skills`, `upgrade`, `situation`. Other words are kept and shown as they are.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// A place in the fit where one of several items can be; the first option is the author's choice (docs/levels.md §4).
/// Items refer to it by `alt_id`; implants and boosters cannot, `list` says that one of them is meant.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Alternative {
    pub id: String,
    #[serde(default)]
    pub options: Vec<AlternativeOption>,
    /// `implants` or `boosters`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub list: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// A named set of choices: alternative id -> position of the option.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Branch {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default)]
    pub picks: BTreeMap<String, usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct HistoryEntry {
    pub at: String,
    /// Who made the changes that followed; `None` for the user.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    pub fit: Fit,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitRefs {
    pub character_id: String,
    pub damage_pattern_id: String,
    pub target_profile_id: String,
    #[serde(default)]
    pub scenario_ids: Vec<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct ProjectedFitLink {
    pub fit_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant_id: Option<String>,
    pub amount: f64,
    pub distance_m: Option<f64>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitLinks {
    #[serde(default)]
    pub booster_fit_ids: Vec<String>,
    #[serde(default)]
    pub projected_fits: Vec<ProjectedFitLink>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// A finished state of a main or variant, kept until the user deletes it.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Version {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(default)]
    pub fit: Fit,
    #[serde(default)]
    pub alternatives: Vec<Alternative>,
    #[serde(default)]
    pub branches: Vec<Branch>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// What the main of a fit is called and what there is to say about it.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct MainInfo {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Another complete fit for the same purpose (docs/levels.md §2). It shares `refs` and `links` with the main.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Variant {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<String>,
    #[serde(default)]
    pub fit: Fit,
    #[serde(default)]
    pub alternatives: Vec<Alternative>,
    #[serde(default)]
    pub branches: Vec<Branch>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub active_branch: Presence<String>,
    /// Oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub versions: Vec<Version>,
    #[serde(default)]
    pub history: Vec<HistoryEntry>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitRelationTarget {
    /// `fit` or `group`.
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant_id: Option<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// The user's own note on how this fit is related to another one. Not shared.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitRelation {
    #[serde(default)]
    pub id: String,
    /// `counters`: made to beat the target; `supports`: flies with it; `replaces`: used in its place; `related`:
    /// anything else. Other words are kept and shown as they are.
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub target: FitRelationTarget,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Describes a collection (`Incursion`) or a set in it (`Incursion/TLA`); the folder is its key in `folder_info`.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FolderInfo {
    pub format: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Lower ones come first; without it the name decides.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "whole_number")]
    pub order: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// `fit`, `alternatives`, `branches`, `history` and `versions` are the main; `variants` have their own (docs/levels.md).
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FitDocument {
    pub format: String,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    /// The language of the texts that are not in `i18n`, in the whole document. Since 1.7, like `order`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// Its place in the folder: lower ones come first, without it the name decides.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "whole_number")]
    pub order: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sde: Option<SdeRef>,
    #[serde(default)]
    pub fit: Fit,
    #[serde(default)]
    pub refs: FitRefs,
    #[serde(default)]
    pub links: FitLinks,
    #[serde(default)]
    pub alternatives: Vec<Alternative>,
    #[serde(default)]
    pub branches: Vec<Branch>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub active_branch: Presence<String>,
    #[serde(default)]
    pub history: Vec<HistoryEntry>,
    /// Oldest first. Since 1.6, like the ones below.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub versions: Vec<Version>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main: Option<MainInfo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub variants: Vec<Variant>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relations: Vec<FitRelation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui: Option<Value>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Character {
    pub id: String,
    pub name: String,
    pub default_level: u8,
    #[serde(default)]
    pub levels: BTreeMap<String, u8>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub security_status: Presence<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_clone: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub builtin: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub esi: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct DamagePattern {
    pub id: String,
    pub name: String,
    pub em: f64,
    pub thermal: f64,
    pub kinetic: f64,
    pub explosive: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub builtin: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct TargetProfile {
    pub id: String,
    pub name: String,
    pub em: f64,
    pub thermal: f64,
    pub kinetic: f64,
    pub explosive: f64,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub signature_radius: Presence<f64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub max_velocity: Presence<f64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub radius: Presence<f64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub hp: Presence<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub builtin: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Scenario {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub builtin: Option<bool>,
    pub target: Value,
    #[serde(default)]
    pub params: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct FleetMember {
    pub fit_id: String,
    pub role: String,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Fleet {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default)]
    pub members: Vec<FleetMember>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GroupRelationKind {
    /// Items act on the target.
    Project,
    /// Fleet boosts.
    Command,
    /// Weapons fire at the target.
    Attack,
}

impl Default for GroupRelationKind {
    fn default() -> Self {
        Self::Project
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GroupSide {
    #[default]
    Friendly,
    Hostile,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct GroupActor {
    pub id: String,
    pub fit_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<GroupSide>,
    /// Identical ships, default 1. Kept as a number so an invalid count is reported, not a parse error.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "whole_number")]
    pub count: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Writes 5.0 as `5`, the way it was read.
fn whole_number<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(count) if count.fract() == 0.0 && count.abs() < 1e15 => serializer.serialize_i64(*count as i64),
        other => other.serialize(serializer),
    }
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct GroupRelation {
    pub id: String,
    pub kind: GroupRelationKind,
    /// Source actor id.
    pub source: String,
    /// Target actor ids.
    #[serde(default)]
    pub targets: Vec<String>,
    /// Ids of modules/drones/fighters inside the source fit document.
    #[serde(default)]
    pub source_item_ids: Vec<String>,
    /// Source ships per target ship; default: every ship of the source actor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub amount: Option<f64>,
    #[serde(default, skip_serializing_if = "Presence::is_missing")]
    pub distance_m: Presence<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    /// `project`: the items hit every target at once (burst projectors, smartbombs).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<bool>,
    /// `attack` only: engine damage-scenario inputs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<serde_json::Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resist_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Group {
    pub format: String,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default)]
    pub actors: Vec<GroupActor>,
    #[serde(default)]
    pub relations: Vec<GroupRelation>,
    /// Since 1.7, like the ones below. Its place in the folder.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "whole_number")]
    pub order: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageRootKind {
    Fit,
    Group,
    /// A collection or set; the id is the folder.
    Folder,
}

impl Default for PackageRootKind {
    fn default() -> Self {
        Self::Fit
    }
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct PackageRoot {
    pub kind: PackageRootKind,
    pub id: String,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Package {
    pub format: String,
    #[serde(default)]
    pub root: PackageRoot,
    #[serde(default)]
    pub library: Library,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Workspace {
    pub format: String,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Host-defined default scope keys.
    #[serde(default)]
    pub defaults: BTreeMap<String, Value>,
    #[serde(default)]
    pub library: Library,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<Translations>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Library {
    pub format: String,
    #[serde(default)]
    pub folders: Vec<String>,
    #[serde(default)]
    pub fits: BTreeMap<String, FitDocument>,
    #[serde(default)]
    pub characters: BTreeMap<String, Character>,
    #[serde(default)]
    pub damage_patterns: BTreeMap<String, DamagePattern>,
    #[serde(default)]
    pub target_profiles: BTreeMap<String, TargetProfile>,
    #[serde(default)]
    pub scenarios: BTreeMap<String, Scenario>,
    #[serde(default)]
    pub fleets: BTreeMap<String, Fleet>,
    #[serde(default)]
    pub groups: BTreeMap<String, Group>,
    /// Since 1.5.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub series: BTreeMap<String, Series>,
    /// Descriptions of collections and sets, by folder. Since 1.6.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub folder_info: BTreeMap<String, FolderInfo>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Where an installed fit or group came from (docs/sharing.md §5).
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Origin {
    pub publication: String,
    pub revision: u64,
    /// Its id inside the package.
    pub record: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package_url: Option<String>,
    /// `record_digest` right after the installation.
    pub digest: String,
}

/// Written by the site that publishes a package (docs/sharing.md §4).
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Publication {
    pub id: String,
    pub revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
}

// Both live in `extra`: a damaged one must not keep a whole library from being read.
fn from_extra<T: serde::de::DeserializeOwned>(extra: &BTreeMap<String, Value>, key: &str) -> Option<T> {
    serde_json::from_value(extra.get(key)?.clone()).ok()
}

impl FitDocument {
    pub fn origin(&self) -> Option<Origin> {
        from_extra(&self.extra, "origin")
    }
}

impl Group {
    pub fn origin(&self) -> Option<Origin> {
        from_extra(&self.extra, "origin")
    }
}

impl Package {
    pub fn publication(&self) -> Option<Publication> {
        from_extra(&self.extra, "publication")
    }
}

/// A fit of a series. `from` is the member it was made from; a member without it is a starting point.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct SeriesMember {
    pub fit_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// What a series is related to.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct SeriesTarget {
    /// `series`, `fit` or `group`.
    pub kind: String,
    pub id: String,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct SeriesRelation {
    pub id: String,
    /// `counters`: made to beat the target; `supports`: flies with it; `replaces`: used in its place; `related`:
    /// anything else. Other words are kept and shown as they are.
    pub kind: String,
    pub target: SeriesTarget,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Superseded by variants and relations; still read and kept (docs/series.md).
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Series {
    pub format: String,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<String>,
    #[serde(default)]
    pub members: Vec<SeriesMember>,
    #[serde(default)]
    pub relations: Vec<SeriesRelation>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}
