//! Main, variants and versions of a fit, and its texts in other languages (docs/levels.md).
use crate::branches::{apply_branch, apply_picks};
use crate::history::keep_in_history;
use crate::resolve::ResolveOptions;
use crate::types::{FitDocument, Library, Presence, Variant, Version};
use crate::util::{now, uid};
use crate::FormatError;
use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;
use std::borrow::Cow;

fn no_variant(id: &str) -> FormatError {
    FormatError::new("VARIANT_NOT_FOUND", format!("Variant not found: {id}"))
}
fn named(id: &Option<String>) -> Option<&str> {
    id.as_deref().filter(|id| !id.is_empty())
}

/// The document with the chosen variant, version and alternatives as its main. Everything that works on a fit works on
/// the result; `put_loadout` writes a changed one back.
pub fn select_loadout(document: &FitDocument, options: &ResolveOptions) -> Result<FitDocument, FormatError> {
    let mut result = document.clone();
    if let Some(id) = named(&options.variant) {
        let variant = document.variants.iter().find(|variant| variant.id == id).ok_or_else(|| no_variant(id))?.clone();
        result.fit = variant.fit;
        result.alternatives = variant.alternatives;
        result.branches = variant.branches;
        result.active_branch = variant.active_branch;
        result.history = variant.history;
        result.versions = variant.versions;
    }
    if let Some(id) = named(&options.version) {
        let version = result.versions.iter().find(|version| version.id == id)
            .ok_or_else(|| FormatError::new("VERSION_NOT_FOUND", format!("Version not found: {id}")))?.clone();
        result.fit = version.fit;
        result.alternatives = version.alternatives;
        result.branches = version.branches;
        result.active_branch = Presence::Missing;
    }
    if let Some(id) = named(&options.branch) {
        result = apply_branch(&result, id)?;
    }
    Ok(if options.picks.is_empty() { result } else { apply_picks(&result, &options.picks) })
}

/// Writes the main of `edited`, a changed result of `select_loadout`, back to the variant (`None`: the main) of `document`.
pub fn put_loadout(document: &FitDocument, variant: Option<&str>, edited: &FitDocument) -> Result<FitDocument, FormatError> {
    let mut result = document.clone();
    let from = edited.clone();
    if let Some(id) = variant.filter(|id| !id.is_empty()) {
        let target = result.variants.iter_mut().find(|variant| variant.id == id).ok_or_else(|| no_variant(id))?;
        target.fit = from.fit;
        target.alternatives = from.alternatives;
        target.branches = from.branches;
        target.active_branch = from.active_branch;
        target.history = from.history;
        target.versions = from.versions;
    } else {
        result.fit = from.fit;
        result.alternatives = from.alternatives;
        result.branches = from.branches;
        result.active_branch = from.active_branch;
        result.history = from.history;
        result.versions = from.versions;
    }
    Ok(result)
}

/// Adds a copy of the main, or of the variant `from`, as a new last variant.
pub fn add_variant(document: &FitDocument, name: &str, from: Option<&str>, id: Option<String>) -> Result<FitDocument, FormatError> {
    let source = select_loadout(document, &ResolveOptions { variant: from.map(str::to_owned), ..ResolveOptions::default() })?;
    let mut result = document.clone();
    result.variants.push(Variant {
        id: id.unwrap_or_else(uid), name: name.to_owned(), fit: source.fit, alternatives: source.alternatives, branches: source.branches, ..Variant::default()
    });
    Ok(result)
}

/// The fit a reference means, with the variant as its main; `None` when there is no such fit or variant.
pub fn referenced_fit<'a>(library: &'a Library, fit_id: &str, variant_id: Option<&str>) -> Option<Cow<'a, FitDocument>> {
    let document = library.fits.get(fit_id)?;
    match variant_id.filter(|id| !id.is_empty()) {
        None => Some(Cow::Borrowed(document)),
        Some(id) => select_loadout(document, &ResolveOptions { variant: Some(id.to_owned()), ..ResolveOptions::default() }).ok().map(Cow::Owned),
    }
}

/// `V` and the number after the highest one in use.
pub fn next_version_name(versions: &[Version]) -> String {
    let number = |name: &str| name.strip_prefix(['V', 'v']).filter(|rest| rest.bytes().all(|byte| byte.is_ascii_digit()))?.parse::<u64>().ok();
    format!("V{}", versions.iter().filter_map(|version| number(&version.name)).max().unwrap_or(0) + 1)
}

/// What is left out: the next number, no notes, the user, the present time, a new id.
#[derive(Clone, Debug, Default)]
pub struct ReleaseOptions {
    pub name: Option<String>,
    pub notes: Option<String>,
    pub by: Option<String>,
    /// RFC 3339 in UTC.
    pub now: Option<String>,
    pub id: Option<String>,
}

/// Keeps the present main as a new version. For a variant: on the result of `select_loadout`, then `put_loadout`.
pub fn release_version(document: &FitDocument, options: ReleaseOptions) -> FitDocument {
    let mut result = document.clone();
    result.versions.push(Version {
        id: options.id.unwrap_or_else(uid),
        name: options.name.unwrap_or_else(|| next_version_name(&document.versions)),
        at: options.now.unwrap_or_else(now),
        by: options.by,
        notes: options.notes,
        fit: document.fit.clone(),
        alternatives: document.alternatives.clone(),
        branches: document.branches.clone(),
        ..Version::default()
    });
    result
}

/// Goes back to a version. The present fit goes into the history first.
pub fn restore_version(document: &FitDocument, version_id: &str, now: &str, by: Option<&str>) -> Result<FitDocument, FormatError> {
    if version_id.is_empty() {
        return Err(FormatError::new("VERSION_NOT_FOUND", "Version not found: "));
    }
    let mut result = select_loadout(document, &ResolveOptions { version: Some(version_id.to_owned()), ..ResolveOptions::default() })?;
    keep_in_history(&mut result, document.fit.clone(), now, by);
    Ok(result)
}

/// A record with its texts in the language, as far as the author wrote them: `zh-CN`, then `zh`, then the author's own.
pub fn localized<T: Clone + Serialize + DeserializeOwned>(record: &T, language: &str) -> T {
    let mut value = crate::digest::to_value(record);
    let Some(texts) = value.get("i18n").and_then(Value::as_object).cloned() else { return record.clone() };
    for tag in [language.split('-').next().unwrap_or_default(), language] {
        let found = texts.iter().find(|(key, _)| key.to_lowercase() == tag.to_lowercase());
        for (key, text) in found.and_then(|(_, texts)| texts.as_object()).into_iter().flatten().filter(|(_, text)| !text.is_null() && text.as_str() != Some("")) {
            value[key.as_str()] = text.clone();
        }
    }
    serde_json::from_value(value).unwrap_or_else(|_| record.clone())
}

/// What a tag of a record with these translations is called in the language; the tag itself without a translation.
pub fn tag_name(i18n: Option<&crate::types::Translations>, tag: &str, language: &str) -> String {
    let texts = localized(&serde_json::json!({ "i18n": i18n }), language);
    texts["tag_names"][tag].as_str().filter(|name| !name.is_empty()).unwrap_or(tag).to_owned()
}
