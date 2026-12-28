//! A library stored as a folder: read it without losing anything, and write back only what changed.
//! The rules are in docs/library-folder.md; ts/src/folder.ts implements the same ones.
use crate::files::{
    clean_path, fit_text, folder_file, folder_text, group_text, index_text, safe_folder, safe_segment, series_text, FormatFile, LibraryIndex, PathTable, FOLDER_FILE, GROUP_DIR, INDEX_PATH, SERIES_DIR,
};
use crate::migrate::migrate_fit_document;
use crate::types::{FitDocument, FolderInfo, Group, Library, Series};
use crate::FormatError;
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;
use std::thread::sleep;
use std::time::Duration;

/// A file that is not part of the loaded library. It is never written or removed.
#[derive(Clone, Debug, PartialEq)]
pub struct FolderProblem {
    pub path: String,
    pub code: String,
    pub message: String,
    pub id: Option<String>,
}

/// What is on disk: the library, and which file holds what. Keep it as the base of the next `sync_directory`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LibraryFolder {
    pub library: Library,
    /// Text of every file of the library as last read or written.
    pub texts: BTreeMap<String, String>,
    pub fit_paths: BTreeMap<String, String>,
    pub group_paths: BTreeMap<String, String>,
    pub series_paths: BTreeMap<String, String>,
    /// Of `folder_info`, by folder.
    pub info_paths: BTreeMap<String, String>,
    pub problems: Vec<FolderProblem>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum FolderChange {
    /// `expect` is the text the file must still have, or `None` when it must not exist yet.
    Write { path: String, text: String, expect: Option<String> },
    Remove { path: String, expect: String },
}

/// Which side wins when both changed: the disk, memory, or the later `modified`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Prefer {
    #[default]
    Disk,
    Mine,
    Newer,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Disk,
    Mine,
}

/// A record changed both on disk and in memory. `kept` says which one the merged library has; the other one is here.
#[derive(Clone, Debug, PartialEq)]
pub struct LibraryConflict {
    pub kind: &'static str,
    pub id: String,
    pub kept: Side,
    pub disk: Option<Value>,
    pub mine: Option<Value>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SyncReport {
    /// The base of the next save; `folder.library` is the library to continue with.
    pub folder: LibraryFolder,
    pub conflicts: Vec<LibraryConflict>,
    pub written: BTreeSet<String>,
    pub removed: BTreeSet<String>,
}

fn normal_text(text: &str) -> String {
    text.trim_start_matches('\u{feff}').replace("\r\n", "\n")
}

/// Same file content, whatever an editor or Git did to the line ends.
pub fn same_text(left: Option<&str>, right: Option<&str>) -> bool {
    left == right || matches!((left, right), (Some(a), Some(b)) if normal_text(a) == normal_text(b))
}

fn parse(text: &str, code: &str, path: &str) -> Result<Value, FormatError> {
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|error| FormatError::new(code, format!("{path}: {error}")))?;
    if value.is_object() { Ok(value) } else { Err(FormatError::new(code, format!("{path}: not a JSON object"))) }
}

fn is_version_of(format: &str, prefix: &str) -> bool {
    format.strip_prefix(prefix).is_some_and(|version| !version.is_empty() && version.bytes().all(|byte| byte.is_ascii_digit()))
}

fn read_index(text: &str) -> Result<LibraryIndex, FormatError> {
    let value = parse(text, "INVALID_LIBRARY_INDEX", INDEX_PATH)?;
    let format = value.get("format").and_then(Value::as_str).unwrap_or("").to_owned();
    if format != "exfa/library-index@1" {
        let code = if is_version_of(&format, "exfa/library-index@") { "UNSUPPORTED_VERSION" } else { "INVALID_LIBRARY_INDEX" };
        return Err(FormatError::new(code, format!("{INDEX_PATH}: unsupported format {format}")));
    }
    serde_json::from_value(value).map_err(|error| FormatError::new("INVALID_LIBRARY_INDEX", format!("{INDEX_PATH}: {error}")))
}

/// A document with a directory of its own, named after its id: a group or a series. `None` when it is something else.
fn read_filed<T: DeserializeOwned>(path: &str, text: &str, kind: &str) -> Result<Option<(String, T)>, FormatError> {
    let (invalid, prefix) = (format!("INVALID_{}", kind.to_uppercase()), format!("exfa/{kind}@"));
    let mut value = parse(text, &invalid, path)?;
    let format = value.get("format").and_then(Value::as_str).unwrap_or("").to_owned();
    if format != format!("{prefix}1") {
        return if is_version_of(&format, &prefix) {
            Err(FormatError::new("UNSUPPORTED_VERSION", format!("{path}: unsupported format {format}")))
        } else {
            Ok(None)
        };
    }
    let id = value.get("id").and_then(Value::as_str).unwrap_or("").to_owned();
    if id.is_empty() {
        return Err(FormatError::new(format!("MISSING_{}_ID", kind.to_uppercase()), format!("The document in {path} has no id")));
    }
    if !value.get("name").is_some_and(Value::is_string) {
        value["name"] = Value::String(id.clone());
    }
    serde_json::from_value(value).map(|document| Some((id, document))).map_err(|error| FormatError::new(invalid, format!("{path}: {error}")))
}

/// Takes a group or series file over, or reports why not.
#[allow(clippy::too_many_arguments)]
fn take_filed<T: DeserializeOwned>(path: &str, text: &str, kind: &str, wanted: fn(&mut PathTable, &str) -> String, modified: fn(&T) -> &str,
    records: &mut BTreeMap<String, T>, paths: &mut BTreeMap<String, String>, texts: &mut BTreeMap<String, String>,
    report: &mut dyn FnMut(&str, FormatError, Option<String>)) {
    let (id, document) = match read_filed::<T>(path, text, kind) {
        Ok(Some(found)) => found,
        Ok(None) => return,
        Err(error) => return report(path, error, None),
    };
    if let Some(held) = paths.get(&id).cloned() {
        let wanted = wanted(&mut PathTable::default(), &id);
        if !beats(path, modified(&document), &wanted, &held, modified(&records[&id]), &wanted) {
            return report(path, duplicate(path, &held), Some(id));
        }
        report(&held, duplicate(&held, path), Some(id.clone()));
        texts.remove(&held);
    }
    records.insert(id.clone(), document);
    paths.insert(id, path.to_owned());
    texts.insert(path.to_owned(), text.to_owned());
}

fn duplicate(path: &str, winner: &str) -> FormatError {
    FormatError::new("DUPLICATE_ID", format!("{path} has the same id as {winner}"))
}

fn group_modified(group: &Group) -> &str {
    group.extra.get("modified").and_then(Value::as_str).unwrap_or("")
}
fn series_modified(series: &Series) -> &str {
    series.modified.as_deref().unwrap_or("")
}

/// The description of a directory. `None` when the file is something else.
fn read_info(path: &str, text: &str) -> Result<Option<FolderInfo>, FormatError> {
    let value = parse(text, "INVALID_FOLDER", path)?;
    match value.get("format").and_then(Value::as_str).unwrap_or("") {
        "exfa/folder@1" => serde_json::from_value(value).map(Some).map_err(|error| FormatError::new("INVALID_FOLDER", format!("{path}: {error}"))),
        format if is_version_of(format, "exfa/folder@") => Err(FormatError::new("UNSUPPORTED_VERSION", format!("{path}: unsupported format {format}"))),
        _ => Ok(None),
    }
}

fn read_fit(path: &str, text: &str) -> Result<FitDocument, FormatError> {
    let value = parse(text, "INVALID_FIT_DOCUMENT", path)?;
    if let Some(format) = value.get("format").and_then(Value::as_str) {
        if format.starts_with("exfa/") && format != "exfa/fit@1" {
            let code = if is_version_of(format, "exfa/fit@") { "UNSUPPORTED_VERSION" } else { "NOT_A_FIT" };
            return Err(FormatError::new(code, format!("{path}: {format} is not a fit of this version")));
        }
    }
    let mut document = migrate_fit_document(value, "").map_err(|error| FormatError::new(error.code, format!("{path}: {}", error.message)))?;
    if document.id.is_empty() {
        return Err(FormatError::new("MISSING_FIT_ID", format!("Fit document in {path} has no id")));
    }
    let parent = path.rsplit_once('/').map(|(parent, _)| parent).unwrap_or("");
    let folder = parent.split('/').map(str::trim).filter(|part| !part.is_empty()).collect::<Vec<_>>().join("/");
    document.folder = if folder.is_empty() { None } else { Some(folder) };
    Ok(document)
}

/// Reads the files of a library folder. Never fails: what cannot be read is listed in `problems` and left alone.
pub fn read_folder(files: &[FormatFile]) -> LibraryFolder {
    let mut folder = LibraryFolder { library: Library { format: "exfa/library@1".to_owned(), ..Library::default() }, ..LibraryFolder::default() };
    let mut problems = Vec::new();
    let mut report = |path: &str, error: FormatError, id: Option<String>| {
        problems.push(FolderProblem { path: path.to_owned(), code: error.code, message: error.message, id });
    };
    let mut cleaned = BTreeMap::new();
    for file in files {
        match clean_path(&file.path) {
            Ok(path) => { cleaned.insert(path, file.text.as_str()); }
            Err(error) => report(&file.path, error, None),
        }
    }
    if let Some(text) = cleaned.get(INDEX_PATH) {
        match read_index(text) {
            Ok(index) => {
                for item in &index.folders {
                    let item = item.split('/').map(str::trim).filter(|part| !part.is_empty()).collect::<Vec<_>>().join("/");
                    if !item.is_empty() && !folder.library.folders.contains(&item) {
                        folder.library.folders.push(item);
                    }
                }
                folder.library.characters = index.characters;
                folder.library.damage_patterns = index.damage_patterns;
                folder.library.target_profiles = index.target_profiles;
                folder.library.scenarios = index.scenarios;
                folder.library.fleets = index.fleets;
                folder.library.groups = index.groups;
                folder.library.extra = index.extra;
                folder.texts.insert(INDEX_PATH.to_owned(), (*text).to_owned());
            }
            Err(error) => report(INDEX_PATH, error, None),
        }
    }
    for (path, text) in &cleaned {
        let parts = path.split('/').collect::<Vec<_>>();
        if path == INDEX_PATH || parts[..parts.len() - 1].iter().any(|part| part.starts_with('.')) {
            continue;
        }
        if parts[parts.len() - 1] == FOLDER_FILE {
            match read_info(path, text) {
                Ok(Some(info)) => {
                    let place = parts[..parts.len() - 1].iter().map(|part| part.trim()).filter(|part| !part.is_empty()).collect::<Vec<_>>().join("/");
                    folder.library.folder_info.insert(place.clone(), info);
                    folder.info_paths.insert(place, path.clone());
                    folder.texts.insert(path.clone(), (*text).to_owned());
                }
                Ok(None) => {}
                Err(error) => report(path, error, None),
            }
            continue;
        }
        let filed = parts.len() > 1 && path.ends_with(".json") && !path.ends_with(".exfa.json");
        if filed && parts[0].eq_ignore_ascii_case(GROUP_DIR) {
            take_filed(path, text, "group", PathTable::group, group_modified, &mut folder.library.groups, &mut folder.group_paths, &mut folder.texts, &mut report);
            continue;
        }
        if filed && parts[0].eq_ignore_ascii_case(SERIES_DIR) {
            take_filed(path, text, "series", PathTable::series, series_modified, &mut folder.library.series, &mut folder.series_paths, &mut folder.texts, &mut report);
            continue;
        }
        if !path.ends_with(".exfa.json") {
            continue;
        }
        let document = match read_fit(path, text) {
            Ok(document) => document,
            Err(error) => { report(path, error, None); continue; }
        };
        let id = document.id.clone();
        if let Some(held) = folder.fit_paths.get(&id).cloned() {
            let other = &folder.library.fits[&id];
            if !beats(path, document.modified.as_deref().unwrap_or(""), &PathTable::default().fit(&document),
                &held, other.modified.as_deref().unwrap_or(""), &PathTable::default().fit(other)) {
                report(path, duplicate(path, &held), Some(id));
                continue;
            }
            report(&held, duplicate(&held, path), Some(id.clone()));
            folder.texts.remove(&held);
        }
        folder.library.fits.insert(id.clone(), document);
        folder.fit_paths.insert(id, path.clone());
        folder.texts.insert(path.clone(), (*text).to_owned());
    }
    folder.problems = problems;
    folder
}

/// Later `modified` wins, then the file name that matches the document, then the first path.
fn beats(path: &str, modified: &str, wanted: &str, held_path: &str, held_modified: &str, held_wanted: &str) -> bool {
    if modified != held_modified { modified > held_modified } else { path == wanted && held_path != held_wanted }
}

fn folder_of(document: &FitDocument) -> String {
    safe_folder(document.folder.as_deref().unwrap_or(""))
}

/// `Some("")` and no folder are the same thing, and a folder is compared as the directory it maps to.
fn same_fit(left: &FitDocument, right: &FitDocument) -> bool {
    if folder_of(left) != folder_of(right) {
        return false;
    }
    let mut left = left.clone();
    left.folder = right.folder.clone();
    left == *right
}

struct Merge {
    prefer: Prefer,
    conflicts: Vec<LibraryConflict>,
}

impl Merge {
    #[allow(clippy::too_many_arguments)]
    fn pick<T: Clone + Serialize>(&mut self, kind: &'static str, id: String, base: Option<&T>, disk: Option<&T>, mine: Option<&T>,
        same: fn(&T, &T) -> bool, modified: fn(&T) -> &str) -> Option<T> {
        let equal = |left: Option<&T>, right: Option<&T>| match (left, right) {
            (None, None) => true,
            (Some(left), Some(right)) => same(left, right),
            _ => false,
        };
        if equal(disk, mine) || equal(mine, base) {
            return disk.cloned();
        }
        if equal(disk, base) {
            return mine.cloned();
        }
        let kept = match (disk, mine) {
            (None, _) => Side::Mine,
            (_, None) => Side::Disk,
            (Some(disk), Some(mine)) => match self.prefer {
                Prefer::Mine => Side::Mine,
                Prefer::Newer if modified(mine) >= modified(disk) => Side::Mine,
                _ => Side::Disk,
            },
        };
        let value = |item: Option<&T>| item.and_then(|item| serde_json::to_value(item).ok());
        self.conflicts.push(LibraryConflict { kind, id, kept, disk: value(disk), mine: value(mine) });
        if kept == Side::Disk { disk.cloned() } else { mine.cloned() }
    }

    fn map<T: Clone + Serialize>(&mut self, kind: &'static str, base: &BTreeMap<String, T>, disk: &BTreeMap<String, T>, mine: &BTreeMap<String, T>,
        same: fn(&T, &T) -> bool, modified: fn(&T) -> &str) -> BTreeMap<String, T> {
        disk.keys().chain(mine.keys()).collect::<BTreeSet<_>>().into_iter().filter_map(|id| {
            self.pick(kind, id.clone(), base.get(id), disk.get(id), mine.get(id), same, modified).map(|value| (id.clone(), value))
        }).collect()
    }

    fn records<T: Clone + PartialEq + Serialize>(&mut self, kind: &'static str, base: &BTreeMap<String, T>, disk: &BTreeMap<String, T>,
        mine: &BTreeMap<String, T>) -> BTreeMap<String, T> {
        self.map(kind, base, disk, mine, T::eq, |_| "")
    }

    fn extra(&mut self, base: &BTreeMap<String, Value>, disk: &BTreeMap<String, Value>, mine: &BTreeMap<String, Value>) -> BTreeMap<String, Value> {
        let mut result = BTreeMap::new();
        for name in disk.keys().chain(mine.keys()).collect::<BTreeSet<_>>() {
            let value = if let (Some(Value::Object(left)), Some(Value::Object(right))) = (disk.get(name), mine.get(name)) {
                let empty = Map::new();
                let common = base.get(name).and_then(Value::as_object).unwrap_or(&empty);
                let mut merged = Map::new();
                for key in left.keys().chain(right.keys()).collect::<BTreeSet<_>>() {
                    if let Some(value) = self.pick("library", format!("{name}.{key}"), common.get(key), left.get(key), right.get(key), Value::eq, |_| "") {
                        merged.insert(key.clone(), value);
                    }
                }
                Some(Value::Object(merged))
            } else {
                self.pick("library", name.clone(), base.get(name), disk.get(name), mine.get(name), Value::eq, |_| "")
            };
            if let Some(value) = value {
                result.insert(name.clone(), value);
            }
        }
        result
    }
}

fn clean_folders(folders: &[String]) -> Vec<String> {
    let mut result = Vec::new();
    for folder in folders.iter().map(|folder| safe_folder(folder)) {
        if !folder.is_empty() && !result.contains(&folder) {
            result.push(folder);
        }
    }
    result
}

/// Three-way merge, record by record. `base` is what both sides started from (`None`: nothing in common).
/// A change always beats a deletion, so nothing that was edited disappears.
pub fn merge_libraries(base: Option<&Library>, disk: &Library, mine: &Library, prefer: Prefer) -> (Library, Vec<LibraryConflict>) {
    let empty = Library::default();
    let base = base.unwrap_or(&empty);
    let mut merge = Merge { prefer, conflicts: Vec::new() };
    let (in_base, on_disk, in_mine) = (clean_folders(&base.folders), clean_folders(&disk.folders), clean_folders(&mine.folders));
    let folders = if in_mine == in_base {
        on_disk
    } else if on_disk == in_base {
        in_mine
    } else {
        let mut all = on_disk.clone();
        all.extend(in_mine.iter().filter(|folder| !on_disk.contains(folder)).cloned());
        all.retain(|folder| !in_base.contains(folder) || (on_disk.contains(folder) && in_mine.contains(folder)));
        all
    };
    let library = Library {
        format: "exfa/library@1".to_owned(),
        folders,
        fits: merge.map("fits", &base.fits, &disk.fits, &mine.fits, same_fit, |fit| fit.modified.as_deref().unwrap_or("")),
        groups: merge.map("groups", &base.groups, &disk.groups, &mine.groups, Group::eq, group_modified),
        series: merge.map("series", &base.series, &disk.series, &mine.series, Series::eq, series_modified),
        folder_info: merge.map("folder_info", &base.folder_info, &disk.folder_info, &mine.folder_info, FolderInfo::eq, |info| info.modified.as_deref().unwrap_or("")),
        characters: merge.records("characters", &base.characters, &disk.characters, &mine.characters),
        damage_patterns: merge.records("damage_patterns", &base.damage_patterns, &disk.damage_patterns, &mine.damage_patterns),
        target_profiles: merge.records("target_profiles", &base.target_profiles, &disk.target_profiles, &mine.target_profiles),
        scenarios: merge.records("scenarios", &base.scenarios, &disk.scenarios, &mine.scenarios),
        fleets: merge.records("fleets", &base.fleets, &disk.fleets, &mine.fleets),
        extra: merge.extra(&base.extra, &disk.extra, &mine.extra),
    };
    (library, merge.conflicts)
}

/// Built-in records come with the program, not with the library.
fn user_library(library: &Library) -> Library {
    let mut library = library.clone();
    library.characters.retain(|_, item| item.builtin != Some(true));
    library.damage_patterns.retain(|_, item| item.builtin != Some(true));
    library.target_profiles.retain(|_, item| item.builtin != Some(true));
    library.scenarios.retain(|_, item| item.builtin != Some(true));
    library
}

/// The file changes that turn what is on disk into `next`, in the order to apply them: new content first, removals last.
pub fn plan_folder(disk: &LibraryFolder, next: &Library) -> Result<Vec<FolderChange>, FormatError> {
    let taken = disk.problems.iter().map(|problem| problem.path.as_str()).collect::<BTreeSet<_>>();
    let mut paths = PathTable::default();
    for path in disk.texts.keys().map(String::as_str).chain(taken.iter().copied()).collect::<BTreeSet<_>>() {
        paths.reserve(path);
    }
    for folder in &next.folders {
        paths.folder(&safe_folder(folder));
    }
    let put = |path: String, text: String| {
        let expect = disk.texts.get(&path).cloned();
        FolderChange::Write { path, text, expect }
    };
    let mut writes = Vec::new();
    let mut dropped = Vec::new();

    for (id, document) in &next.fits {
        let (Some(held), Some(path)) = (disk.library.fits.get(id), disk.fit_paths.get(id)) else {
            writes.push(put(paths.fit(document), fit_text(document)?));
            continue;
        };
        if same_fit(held, document) {
            continue;
        }
        // The user may have renamed the file: it only moves when the name or the folder of the fit changes.
        let moved = folder_of(document).to_lowercase() != folder_of(held).to_lowercase()
            || safe_segment(&document.name, "fit").to_lowercase() != safe_segment(&held.name, "fit").to_lowercase();
        let text = fit_text(document)?;
        if !moved && !taken.contains(path.as_str()) {
            if text != fit_text(held)? {
                writes.push(put(path.clone(), text));
            }
            continue;
        }
        writes.push(put(paths.fit(document), text));
        dropped.push(path);
    }
    dropped.extend(disk.library.fits.keys().filter(|id| !next.fits.contains_key(*id)).filter_map(|id| disk.fit_paths.get(id)));

    fn filed<'a, T: PartialEq>(kind: (&BTreeMap<String, T>, &'a BTreeMap<String, String>, &BTreeMap<String, T>), taken: &BTreeSet<&str>,
        mut path_of: impl FnMut(&str) -> String, text: fn(&T) -> Result<String, FormatError>, dropped: &mut Vec<&'a String>)
        -> Result<Vec<(String, String)>, FormatError> {
        let (held, paths, next) = kind;
        let mut files = Vec::new();
        for (id, record) in next {
            let path = paths.get(id);
            if path.is_some() && held.get(id) == Some(record) {
                continue;
            }
            let target = match path {
                Some(path) if !taken.contains(path.as_str()) => path.clone(),
                _ => path_of(id),
            };
            files.push((target, text(record)?));
        }
        dropped.extend(held.keys().filter(|id| !next.contains_key(*id)).filter_map(|id| paths.get(id)));
        Ok(files)
    }
    let groups = (&disk.library.groups, &disk.group_paths, &next.groups);
    let series = (&disk.library.series, &disk.series_paths, &next.series);
    let mut files = filed(groups, &taken, |id| paths.group(id), group_text, &mut dropped)?;
    files.extend(filed(series, &taken, |id| paths.series(id), series_text, &mut dropped)?);
    writes.extend(files.into_iter().map(|(path, text)| put(path, text)));

    let mut holders: BTreeMap<String, String> = BTreeMap::new();
    for (id, info) in &next.folder_info {
        let path = disk.info_paths.get(id).cloned().unwrap_or_else(|| folder_file(&paths.folder(&safe_folder(id))));
        let key = path.to_lowercase();
        // Two spellings of one folder: the one on disk, or the first, has the file.
        let holder = next.folder_info.keys().find(|other| disk.info_paths.get(*other).is_some_and(|held| held.to_lowercase() == key))
            .or_else(|| holders.get(&key)).unwrap_or(id).clone();
        let skip = holder != *id || taken.contains(path.as_str()) || disk.library.folder_info.get(id) == Some(info);
        holders.insert(key, holder);
        if !skip {
            writes.push(put(path, folder_text(info)?));
        }
    }
    dropped.extend(disk.library.folder_info.keys().filter(|id| !next.folder_info.contains_key(*id))
        .filter_map(|id| disk.info_paths.get(id)).filter(|path| !holders.contains_key(&path.to_lowercase())));

    if !taken.contains(INDEX_PATH) {
        // Up to 1.3 the index repeated the groups. They have their own files now.
        let stale = match disk.texts.get(INDEX_PATH) {
            Some(text) => !read_index(text)?.groups.is_empty(),
            None => true,
        };
        if stale || LibraryIndex::from(&disk.library) != LibraryIndex::from(next) {
            writes.push(put(INDEX_PATH.to_owned(), index_text(next)?));
        }
    }
    for path in dropped {
        if let Some(expect) = disk.texts.get(path) {
            writes.push(FolderChange::Remove { path: path.clone(), expect: expect.clone() });
        }
    }
    Ok(writes)
}

fn io_error(path: &str, error: &std::io::Error) -> FormatError {
    FormatError::new("IO_ERROR", format!("{path}: {error}"))
}

fn collect(directory: &Path, prefix: &str, files: &mut Vec<FormatFile>, problems: &mut Vec<FolderProblem>) -> Result<(), FormatError> {
    for entry in fs::read_dir(directory).map_err(|error| io_error(prefix, &error))? {
        let entry = entry.map_err(|error| io_error(prefix, &error))?;
        let kind = entry.file_type().map_err(|error| io_error(prefix, &error))?;
        let Ok(name) = entry.file_name().into_string() else { continue };
        let relative = if prefix.is_empty() { name.clone() } else { format!("{prefix}/{name}") };
        if kind.is_dir() {
            if !name.starts_with('.') {
                collect(&entry.path(), &relative, files, problems)?;
            }
        } else if kind.is_file() && name.ends_with(".json") {
            match fs::read_to_string(entry.path()) {
                Ok(text) => files.push(FormatFile { path: relative, text }),
                // Removed since the directory was listed.
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) if name.ends_with(".exfa.json") || name == FOLDER_FILE || prefix.eq_ignore_ascii_case(GROUP_DIR) || prefix.eq_ignore_ascii_case(SERIES_DIR) => problems.push(FolderProblem {
                    message: format!("{relative}: {error}"), path: relative, code: "UNREADABLE".to_owned(), id: None,
                }),
                Err(_) => {}
            }
        }
    }
    Ok(())
}

/// Loads a library folder. Files that cannot be read are listed in `problems`; only a missing folder is an error.
pub fn open_directory(path: impl AsRef<Path>) -> Result<LibraryFolder, FormatError> {
    let (mut files, mut unreadable) = (Vec::new(), Vec::new());
    collect(path.as_ref(), "", &mut files, &mut unreadable)?;
    let mut folder = read_folder(&files);
    folder.problems.extend(unreadable);
    folder.problems.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(folder)
}

/// Virus scanners and sync clients hold files for a moment on Windows.
fn retry<T>(mut action: impl FnMut() -> std::io::Result<T>) -> std::io::Result<T> {
    let mut wait = 10;
    loop {
        match action() {
            Err(error) if error.kind() == ErrorKind::PermissionDenied && wait <= 320 => {
                sleep(Duration::from_millis(wait));
                wait *= 2;
            }
            result => return result,
        }
    }
}

fn current(root: &Path, path: &str) -> Result<Option<String>, FormatError> {
    match retry(|| fs::read(root.join(path))) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(io_error(path, &error)),
    }
}

/// Replaces the file in one step: a crash leaves the old or the new content, never half of it.
fn replace(root: &Path, path: &str, text: &str) -> Result<(), FormatError> {
    let target = root.join(path);
    let parent = target.parent().unwrap_or(root);
    let temporary = parent.join(format!(".{}.exfa-tmp", crate::util::uid()));
    let result = fs::create_dir_all(parent).and_then(|()| {
        let mut file = fs::File::create(&temporary)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        drop(file);
        retry(|| fs::rename(&temporary, &target))
    });
    result.map_err(|error| {
        let _ = fs::remove_file(&temporary);
        io_error(path, &error)
    })
}

fn remove(root: &Path, path: &str) -> Result<(), FormatError> {
    let target = root.join(path);
    match retry(|| fs::remove_file(&target)) {
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(io_error(path, &error)),
        _ => {}
    }
    let mut parent = target.parent();
    while let Some(directory) = parent.filter(|directory| *directory != root) {
        // Fails when something is left in it, which is what we want.
        if fs::remove_dir(directory).is_err() {
            break;
        }
        parent = directory.parent();
    }
    Ok(())
}

/// Files that cannot be read any more count as unchanged since `base`, not as deleted. So does a missing index: its
/// records are deleted one by one, never by removing the file.
fn keep_unreadable(disk: &mut LibraryFolder, base: Option<&LibraryFolder>) {
    let Some(base) = base else { return };
    if !disk.texts.contains_key(INDEX_PATH) {
        disk.library.folders = base.library.folders.clone();
        disk.library.characters = base.library.characters.clone();
        disk.library.damage_patterns = base.library.damage_patterns.clone();
        disk.library.target_profiles = base.library.target_profiles.clone();
        disk.library.scenarios = base.library.scenarios.clone();
        disk.library.fleets = base.library.fleets.clone();
        disk.library.extra = base.library.extra.clone();
    }
    for problem in disk.problems.iter().filter(|problem| problem.code != "DUPLICATE_ID" && problem.path != INDEX_PATH) {
        if let Some((id, path)) = base.fit_paths.iter().find(|(_, path)| **path == problem.path) {
            if let (false, Some(document)) = (disk.fit_paths.contains_key(id), base.library.fits.get(id)) {
                disk.library.fits.insert(id.clone(), document.clone());
                disk.fit_paths.insert(id.clone(), path.clone());
            }
        }
        if let Some((id, path)) = base.group_paths.iter().find(|(_, path)| **path == problem.path) {
            if let (false, Some(group)) = (disk.group_paths.contains_key(id), base.library.groups.get(id)) {
                disk.library.groups.insert(id.clone(), group.clone());
                disk.group_paths.insert(id.clone(), path.clone());
            }
        }
        if let Some((id, path)) = base.series_paths.iter().find(|(_, path)| **path == problem.path) {
            if let (false, Some(series)) = (disk.series_paths.contains_key(id), base.library.series.get(id)) {
                disk.library.series.insert(id.clone(), series.clone());
                disk.series_paths.insert(id.clone(), path.clone());
            }
        }
        if let Some((id, path)) = base.info_paths.iter().find(|(_, path)| **path == problem.path) {
            if let (false, Some(info)) = (disk.info_paths.contains_key(id), base.library.folder_info.get(id)) {
                disk.library.folder_info.insert(id.clone(), info.clone());
                disk.info_paths.insert(id.clone(), path.clone());
            }
        }
    }
}

/// Brings the folder and `mine` together: takes over what changed on disk since `base`, then writes what changed in
/// `mine`. Continue with the returned `folder` as the next base and `folder.library` as the library.
pub fn sync_directory(path: impl AsRef<Path>, base: Option<&LibraryFolder>, mine: &Library, prefer: Prefer) -> Result<SyncReport, FormatError> {
    let root = path.as_ref();
    let mine = user_library(mine);
    if base.is_none() {
        fs::create_dir_all(root).map_err(|error| io_error("", &error))?;
    }
    let (mut written, mut removed) = (BTreeSet::new(), BTreeSet::new());
    'attempt: for _ in 0..5 {
        let missing = || FormatError::new("FOLDER_MISSING", "The library folder is empty or not available");
        let mut disk = match open_directory(root) {
            Err(_) if base.is_some() && !root.is_dir() => return Err(missing()),
            result => result?,
        };
        if let Some(problem) = disk.problems.iter().find(|problem| problem.path == INDEX_PATH && problem.code == "UNSUPPORTED_VERSION") {
            return Err(FormatError::new(problem.code.clone(), problem.message.clone()));
        }
        // An unplugged drive or a cloud folder that is not there yet is not a library whose fits were all deleted.
        if base.is_some_and(|base| !base.texts.is_empty()) && disk.texts.is_empty() && disk.problems.is_empty() {
            return Err(missing());
        }
        keep_unreadable(&mut disk, base);
        let (library, conflicts) = merge_libraries(base.map(|base| &base.library), &disk.library, &mine, prefer);
        let mut texts = disk.texts.clone();
        for change in plan_folder(&disk, &library)? {
            let (path, expect) = match &change {
                FolderChange::Write { path, expect, .. } => (path, expect.as_deref()),
                FolderChange::Remove { path, expect } => (path, Some(expect.as_str())),
            };
            // Somebody wrote the file since we read it: start again from what is there now.
            if !same_text(current(root, path)?.as_deref(), expect) {
                continue 'attempt;
            }
            match change {
                FolderChange::Write { path, text, .. } => {
                    replace(root, &path, &text)?;
                    written.insert(path.clone());
                    texts.insert(path, text);
                }
                FolderChange::Remove { path, .. } => {
                    remove(root, &path)?;
                    texts.remove(&path);
                    removed.insert(path);
                }
            }
        }
        let files = texts.into_iter().map(|(path, text)| FormatFile { path, text }).collect::<Vec<_>>();
        let mut folder = read_folder(&files);
        folder.problems = disk.problems.clone();
        disk.library = library;
        keep_unreadable(&mut folder, Some(&disk));
        return Ok(SyncReport { folder, conflicts, written, removed });
    }
    Err(FormatError::new("FOLDER_BUSY", "The library folder keeps changing while it is being saved"))
}
