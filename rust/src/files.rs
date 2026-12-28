use crate::folder::{open_directory, read_folder, sync_directory, LibraryFolder, Prefer};
use crate::types::{Character, DamagePattern, FitDocument, Fleet, FolderInfo, Group, Library, Scenario, Series, TargetProfile};
use crate::FormatError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

pub(crate) const INDEX_PATH: &str = "library.exfa.json";
pub(crate) const GROUP_DIR: &str = "groups";
pub(crate) const SERIES_DIR: &str = "series";
/// In the directory it describes.
pub(crate) const FOLDER_FILE: &str = "_folder.json";

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub(crate) struct LibraryIndex {
    pub(crate) format: String,
    #[serde(default)]
    pub(crate) folders: Vec<String>,
    #[serde(default)]
    pub(crate) characters: BTreeMap<String, Character>,
    #[serde(default)]
    pub(crate) damage_patterns: BTreeMap<String, DamagePattern>,
    #[serde(default)]
    pub(crate) target_profiles: BTreeMap<String, TargetProfile>,
    #[serde(default)]
    pub(crate) scenarios: BTreeMap<String, Scenario>,
    #[serde(default)]
    pub(crate) fleets: BTreeMap<String, Fleet>,
    /// Written up to 1.3 only; groups have their own files.
    #[serde(default, skip_serializing)]
    pub(crate) groups: BTreeMap<String, Group>,
    #[serde(flatten)]
    pub(crate) extra: BTreeMap<String, Value>,
}

impl From<&Library> for LibraryIndex {
    fn from(library: &Library) -> Self {
        let mut folders = Vec::new();
        for folder in library.folders.iter().map(|folder| safe_folder(folder)) {
            if !folder.is_empty() && !folders.contains(&folder) {
                folders.push(folder);
            }
        }
        Self {
            format: "exfa/library-index@1".to_owned(),
            folders,
            characters: library.characters.clone(),
            damage_patterns: library.damage_patterns.clone(),
            target_profiles: library.target_profiles.clone(),
            scenarios: library.scenarios.clone(),
            fleets: library.fleets.clone(),
            groups: BTreeMap::new(),
            extra: library.extra.clone(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct FormatFile {
    pub path: String,
    pub text: String,
}

fn is_reserved(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) && stem.as_bytes()[3].is_ascii_digit())
}

/// One path segment that Windows, macOS and Linux all accept: at most 80 characters and 120 UTF-8 bytes, no reserved
/// device name, no leading dot (hidden) and no trailing dot (dropped by Windows).
pub(crate) fn safe_segment(value: &str, empty: &str) -> String {
    let replaced: String = value.chars().map(|character| {
        if character.is_control() || matches!(character, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { character }
    }).collect();
    let mut cut = String::new();
    for character in replaced.trim().chars().take(80) {
        if cut.len() + character.len_utf8() > 120 {
            break;
        }
        cut.push(character);
    }
    let cut = cut.trim();
    let start = cut.len() - cut.trim_start_matches('.').len();
    let middle = &cut[start..];
    let end = middle.len() - middle.trim_end_matches('.').len();
    let result = format!("{}{}{}", "_".repeat(start), &middle[..middle.len() - end], "_".repeat(end));
    if result.is_empty() {
        return empty.to_owned();
    }
    if is_reserved(&result) { format!("_{result}") } else { result }
}

pub(crate) fn safe_folder(folder: &str) -> String {
    folder.split('/').map(str::trim).filter(|part| !part.is_empty())
        .map(|part| safe_segment(part, "_")).collect::<Vec<_>>().join("/")
}

fn safe_id(id: &str) -> String {
    let mut result = String::new();
    for byte in id.bytes() {
        let character = byte as char;
        if character.is_ascii_alphanumeric() || "-_.!~'()".contains(character) {
            result.push(character);
        } else {
            result.push_str(&format!("%{byte:02X}"));
        }
    }
    result
}

fn pretty_json<T: Serialize>(value: &T) -> Result<String, FormatError> {
    let mut text = serde_json::to_string_pretty(value).map_err(|error| FormatError::new("JSON_ENCODE", error.to_string()))?;
    text.push('\n');
    Ok(text)
}

/// Text of `library.exfa.json`: everything that has no file of its own.
pub(crate) fn index_text(library: &Library) -> Result<String, FormatError> {
    pretty_json(&LibraryIndex::from(library))
}

/// Text of a fit file. The folder is the directory, so it is not repeated in the file.
pub(crate) fn fit_text(document: &FitDocument) -> Result<String, FormatError> {
    let mut on_disk = document.clone();
    on_disk.folder = None;
    pretty_json(&on_disk)
}

pub(crate) fn group_text(group: &Group) -> Result<String, FormatError> {
    pretty_json(group)
}

pub(crate) fn series_text(series: &Series) -> Result<String, FormatError> {
    pretty_json(series)
}

pub(crate) fn folder_text(info: &FolderInfo) -> Result<String, FormatError> {
    pretty_json(info)
}

pub(crate) fn folder_file(folder: &str) -> String {
    if folder.is_empty() { FOLDER_FILE.to_owned() } else { format!("{folder}/{FOLDER_FILE}") }
}

/// Hands out paths that do not collide on file systems that ignore case.
#[derive(Default)]
pub(crate) struct PathTable {
    used: BTreeSet<String>,
    spelling: BTreeMap<String, String>,
}

impl PathTable {
    /// Marks an existing file (and the spelling of its directories) as taken.
    pub(crate) fn reserve(&mut self, path: &str) {
        self.used.insert(path.to_lowercase());
        self.folder(path.rsplit_once('/').map(|(parent, _)| parent).unwrap_or(""));
    }

    /// The folder with the spelling first seen for each level (`pvp` and `PvP` are one directory on Windows).
    pub(crate) fn folder(&mut self, path: &str) -> String {
        let mut result = String::new();
        for part in path.split('/').filter(|part| !part.is_empty()) {
            let next = if result.is_empty() { part.to_owned() } else { format!("{result}/{part}") };
            result = self.spelling.entry(next.to_lowercase()).or_insert(next).clone();
        }
        result
    }

    fn take(&mut self, stem: &str, extension: &str) -> String {
        let mut path = format!("{stem}{extension}");
        let mut number = 1;
        while !self.used.insert(path.to_lowercase()) {
            number += 1;
            path = format!("{stem}~{number}{extension}");
        }
        path
    }

    pub(crate) fn fit(&mut self, document: &FitDocument) -> String {
        let folder = self.folder(&safe_folder(document.folder.as_deref().unwrap_or("")));
        let prefix = if folder.is_empty() { String::new() } else { format!("{folder}/") };
        self.take(&format!("{prefix}{}.{}", safe_segment(&document.name, "fit"), safe_id(&document.id)), ".exfa.json")
    }

    pub(crate) fn group(&mut self, id: &str) -> String {
        self.take(&format!("{GROUP_DIR}/{}", safe_id(id)), ".json")
    }

    pub(crate) fn series(&mut self, id: &str) -> String {
        self.take(&format!("{SERIES_DIR}/{}", safe_id(id)), ".json")
    }
}

/// A whole library as a new set of files. To write into a folder that already holds a library use `sync_directory`.
pub fn to_files(library: &Library) -> Result<Vec<FormatFile>, FormatError> {
    let mut paths = PathTable::default();
    for folder in &library.folders {
        paths.folder(&safe_folder(folder));
    }
    let mut files = vec![FormatFile { path: INDEX_PATH.to_owned(), text: index_text(library)? }];
    for (folder, info) in &library.folder_info {
        let path = folder_file(&paths.folder(&safe_folder(folder)));
        if files.iter().all(|file| file.path != path) {
            files.push(FormatFile { path, text: folder_text(info)? });
        }
    }
    let mut documents = library.fits.values().collect::<Vec<_>>();
    documents.sort_by_key(|document| {
        format!("{}/{}.{}.exfa.json", safe_folder(document.folder.as_deref().unwrap_or("")),
            safe_segment(&document.name, "fit"), safe_id(&document.id))
    });
    for document in documents {
        files.push(FormatFile { path: paths.fit(document), text: fit_text(document)? });
    }
    let mut groups = library.groups.values().collect::<Vec<_>>();
    groups.sort_by(|left, right| left.id.cmp(&right.id));
    for group in groups {
        files.push(FormatFile { path: paths.group(&group.id), text: group_text(group)? });
    }
    for series in library.series.values() {
        files.push(FormatFile { path: paths.series(&series.id), text: series_text(series)? });
    }
    Ok(files)
}

pub(crate) fn clean_path(path: &str) -> Result<String, FormatError> {
    let mut normalized = path.replace('\\', "/");
    while let Some(rest) = normalized.strip_prefix("./") {
        normalized = rest.trim_start_matches('/').to_owned();
    }
    let drive = normalized.len() > 1 && normalized.as_bytes()[1] == b':' && normalized.as_bytes()[0].is_ascii_alphabetic();
    if normalized.starts_with('/') || drive || normalized.split('/').any(|part| part == "..") {
        return Err(FormatError::new("UNSAFE_PATH", format!("Unsafe format path: {path}")));
    }
    Ok(normalized)
}

/// Strict reader: fails on the first file that cannot be read. `read_folder` reports such files instead.
pub fn from_files(files: &[FormatFile]) -> Result<Library, FormatError> {
    strict(read_folder(files))
}

fn strict(folder: LibraryFolder) -> Result<Library, FormatError> {
    match folder.problems.into_iter().find(|problem| problem.code != "DUPLICATE_ID") {
        Some(problem) => Err(FormatError::new(problem.code, problem.message)),
        None => Ok(folder.library),
    }
}

/// Loads a library folder and fails when any of its files cannot be read; see `open_directory`.
pub fn read_directory(path: impl AsRef<Path>) -> Result<Library, FormatError> {
    strict(open_directory(path)?)
}

/// Writes the library into a folder. Fits that are only in the folder stay; those in both are replaced.
pub fn write_directory(path: impl AsRef<Path>, library: &Library) -> Result<(), FormatError> {
    sync_directory(path, None, library, Prefer::Mine).map(|_| ())
}
