//! Collections and sets: where the fits of a library are (docs/levels.md §1).
use crate::files::{safe_folder, safe_segment};
use crate::types::{FolderInfo, Library};
use crate::FormatError;
use serde::Serialize;
use std::cmp::Ordering;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Place {
    /// `Incursion/TLA`: the `folder` of the fits in it.
    pub folder: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub info: Option<FolderInfo>,
    /// Ids of what is directly in it, by `order`, then by name.
    pub fits: Vec<String>,
    pub groups: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Collection {
    #[serde(flatten)]
    pub place: Place,
    pub sets: Vec<Place>,
}

/// `fits` and `groups` are the unsorted ones.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct LibraryPlaces {
    pub fits: Vec<String>,
    pub groups: Vec<String>,
    pub collections: Vec<Collection>,
}

fn same(left: &str, right: &str) -> bool {
    left.to_lowercase() == right.to_lowercase()
}
fn inside(folder: &str, parent: &str) -> bool {
    same(folder, parent) || folder.to_lowercase().starts_with(&format!("{}/", parent.to_lowercase()))
}
fn depth(folder: &str) -> usize {
    if folder.is_empty() { 0 } else { folder.split('/').count() }
}

/// The description of a folder; upper and lower case are the same folder.
pub fn folder_info<'a>(library: &'a Library, folder: &str) -> Option<&'a FolderInfo> {
    let folder = safe_folder(folder);
    library.folder_info.iter().find(|(key, _)| same(&safe_folder(key), &folder)).map(|(_, info)| info)
}

/// Whether a folder is `root` or below it, as the directories they map to.
pub(crate) fn in_folder(folder: &str, root: &str) -> bool {
    let root = safe_folder(root);
    !root.is_empty() && inside(&safe_folder(folder), &root)
}

fn new_place(library: &Library, folder: &str) -> Place {
    let info = folder_info(library, folder).cloned();
    let parts = folder.split('/').collect::<Vec<_>>();
    let last = parts[parts.len() - 1];
    // The name in the description counts only while the directory still fits it.
    let own = info.as_ref().and_then(|info| info.name.clone()).filter(|name| !name.is_empty() && same(&safe_segment(name, "_"), last)).unwrap_or_else(|| last.to_owned());
    let mut name = parts[parts.len().min(2) - 1..parts.len() - 1].iter().map(|part| (*part).to_owned()).collect::<Vec<_>>();
    name.push(own);
    Place { folder: folder.to_owned(), name: name.join(" / "), info, ..Place::default() }
}

impl LibraryPlaces {
    /// The lists of fits and groups of a folder, which is added when it is not there yet.
    fn at(&mut self, library: &Library, folder: &str) -> (&mut Vec<String>, &mut Vec<String>) {
        let folder = safe_folder(folder);
        let Some(first) = folder.split('/').next().filter(|first| !first.is_empty()) else { return (&mut self.fits, &mut self.groups) };
        let index = self.collections.iter().position(|held| same(&held.place.folder, first)).unwrap_or_else(|| {
            self.collections.push(Collection { place: new_place(library, first), sets: Vec::new() });
            self.collections.len() - 1
        });
        let collection = &mut self.collections[index];
        if first == folder {
            return (&mut collection.place.fits, &mut collection.place.groups);
        }
        let index = collection.sets.iter().position(|held| same(&held.folder, &folder)).unwrap_or_else(|| {
            collection.sets.push(new_place(library, &folder));
            collection.sets.len() - 1
        });
        let set = &mut collection.sets[index];
        (&mut set.fits, &mut set.groups)
    }
}

fn rank(left: Option<f64>, right: Option<f64>) -> Ordering {
    left.unwrap_or(f64::INFINITY).partial_cmp(&right.unwrap_or(f64::INFINITY)).unwrap_or(Ordering::Equal)
}

fn in_order(left: &Place, right: &Place) -> Ordering {
    let order = |place: &Place| place.info.as_ref().and_then(|info| info.order);
    rank(order(left), order(right))
        .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
        .then_with(|| left.folder.cmp(&right.folder))
}

/// The collections of a library with their sets, in the order to show them.
pub fn list_collections(library: &Library) -> LibraryPlaces {
    let mut result = LibraryPlaces::default();
    for folder in library.folders.iter().chain(library.folder_info.keys()) {
        result.at(library, folder);
    }
    let mut fits = library.fits.values().collect::<Vec<_>>();
    fits.sort_by_cached_key(|document| (document.name.to_lowercase(), &document.id));
    fits.sort_by(|left, right| rank(left.order, right.order));
    for document in fits {
        result.at(library, document.folder.as_deref().unwrap_or("")).0.push(document.id.clone());
    }
    let mut groups = library.groups.values().collect::<Vec<_>>();
    groups.sort_by_cached_key(|group| (group.name.to_lowercase(), &group.id));
    groups.sort_by(|left, right| rank(left.order, right.order));
    for group in groups {
        result.at(library, group.folder.as_deref().unwrap_or("")).1.push(group.id.clone());
    }
    result.collections.sort_by(|left, right| in_order(&left.place, &right.place));
    for collection in &mut result.collections {
        collection.sets.sort_by(in_order);
    }
    result
}

/// Renames or moves a collection or set with everything in it. `to` may exist already; its description stays. Moving a
/// place into the one above it, or a collection to `""`, dissolves it and drops its description.
pub fn move_folder(library: &mut Library, from: &str, to: &str) -> Result<(), FormatError> {
    let (source, target) = (safe_folder(from), safe_folder(to));
    if source.is_empty() || source == target {
        return Ok(());
    }
    let moved = |folder: &str| {
        let rest = folder.split('/').skip(depth(&source));
        Some(target.as_str()).into_iter().filter(|target| !target.is_empty()).chain(rest).collect::<Vec<_>>().join("/")
    };
    let folders = library.folders.iter().map(|folder| safe_folder(folder)).collect::<Vec<_>>();
    let records = |library: &mut Library, act: &mut dyn FnMut(&mut Option<String>)| {
        library.fits.values_mut().for_each(|record| act(&mut record.folder));
        library.groups.values_mut().for_each(|record| act(&mut record.folder));
        library.fleets.values_mut().for_each(|record| act(&mut record.folder));
    };
    let mut concerned = folders.iter().cloned().chain(library.folder_info.keys().map(|key| safe_folder(key))).collect::<Vec<_>>();
    records(library, &mut |folder| concerned.extend(folder.as_deref().map(safe_folder)));
    for folder in concerned.iter().filter(|folder| inside(folder, &source)) {
        if depth(&moved(folder)) > depth(folder).max(2) {
            return Err(FormatError::new("FOLDER_TOO_DEEP", format!("A set cannot hold another one: {}", moved(folder))));
        }
    }
    records(library, &mut |held| {
        if let Some(folder) = held.as_deref().map(safe_folder).filter(|folder| inside(folder, &source)) {
            *held = Some(moved(&folder)).filter(|folder| !folder.is_empty());
        }
    });
    library.folders.clear();
    for folder in folders {
        let folder = if inside(&folder, &source) { moved(&folder) } else { folder };
        if !folder.is_empty() && !library.folders.contains(&folder) {
            library.folders.push(folder);
        }
    }
    let keys = library.folder_info.keys().filter(|key| inside(&safe_folder(key), &source)).cloned().collect::<Vec<_>>();
    for key in keys {
        let Some(info) = library.folder_info.remove(&key) else { continue };
        let (own, folder) = (safe_folder(&key), moved(&safe_folder(&key)));
        let dissolved = same(&own, &source) && (target.is_empty() || inside(&source, &target)) && !same(&source, &target);
        if !dissolved && folder_info(library, &folder).is_none() {
            library.folder_info.insert(folder, info);
        }
    }
    Ok(())
}
