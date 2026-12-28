//! Runs fixtures/folder.json on a real directory; ts/test/folder.test.ts runs the same cases in memory.
use exfa_format::{open_directory, read_directory, sync_directory, to_files, write_directory, Library, Prefer, Side};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let path = std::env::temp_dir().join(format!("exfa-folder-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&path).expect("temporary directory");
        Self(path)
    }
    fn write(&self, path: &str, value: &Value) {
        let text = value.as_str().map(str::to_owned).unwrap_or_else(|| serde_json::to_string_pretty(value).unwrap());
        let target = self.0.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, text).unwrap();
    }
    fn files(&self) -> BTreeMap<String, String> {
        fn walk(root: &Path, directory: &Path, files: &mut BTreeMap<String, String>) {
            for entry in fs::read_dir(directory).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() { walk(root, &path, files); continue; }
                let name = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
                files.insert(name, fs::read_to_string(&path).unwrap());
            }
        }
        let mut files = BTreeMap::new();
        walk(&self.0, &self.0, &mut files);
        files
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn fixture(name: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures").join(name);
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

fn library(name: &str) -> Library {
    serde_json::from_value(fixture(name)).unwrap()
}

fn edited(library: &Library, edits: &Value) -> Library {
    let mut value = serde_json::to_value(library).unwrap();
    for edit in edits.as_array().into_iter().flatten() {
        let (kind, id) = (edit["kind"].as_str().unwrap(), edit["id"].as_str().unwrap());
        match edit["op"].as_str().unwrap() {
            "delete" => { value[kind].as_object_mut().unwrap().remove(id); }
            "put" => value[kind][id] = edit["value"].clone(),
            _ => for (key, item) in edit["values"].as_object().unwrap() { value[kind][id][key] = item.clone(); },
        }
    }
    // The TypeScript type is loose; give documents the parts a Rust host would have.
    for (id, fit) in value["fits"].as_object_mut().unwrap() {
        *fit = serde_json::to_value(exfa_format::migrate_fit_document(fit.clone(), id).unwrap()).unwrap();
    }
    serde_json::from_value(value).unwrap()
}

fn set(value: &Value) -> BTreeSet<String> {
    value.as_array().unwrap().iter().map(|item| item.as_str().unwrap().to_owned()).collect()
}

fn run(case: &Value) {
    let folder = Folder::new();
    for (path, value) in case["start"].as_object().unwrap() { folder.write(path, value); }
    let base = open_directory(&folder.0).unwrap();
    for path in case["outside"]["remove"].as_array().into_iter().flatten() { fs::remove_file(folder.0.join(path.as_str().unwrap())).unwrap(); }
    for (path, value) in case["outside"]["write"].as_object().into_iter().flatten() { folder.write(path, value); }
    let prefer = match case["prefer"].as_str() { Some("mine") => Prefer::Mine, Some("newer") => Prefer::Newer, _ => Prefer::Disk };
    let mine = edited(&base.library, &case["edits"]);
    let before = folder.files();
    let result = sync_directory(&folder.0, Some(&base), &mine, prefer);
    if let Some(code) = case["error"].as_str() {
        assert_eq!(result.unwrap_err().code, code);
        assert_eq!(folder.files(), before);
        return;
    }
    let result = result.unwrap();
    let after = folder.files();
    let expected = case["files"].as_object().unwrap();
    assert_eq!(after.keys().collect::<BTreeSet<_>>(), expected.keys().collect::<BTreeSet<_>>());
    for (path, name) in expected {
        if let Some(name) = name.as_str() {
            let value: Value = serde_json::from_str(after[path].trim_start_matches('\u{feff}')).unwrap();
            assert_eq!(value["name"], name, "{path}");
        }
    }
    if case["written"].is_array() { assert_eq!(result.written, set(&case["written"])); }
    if case["removed"].is_array() { assert_eq!(result.removed, set(&case["removed"])); }
    let problems = result.folder.problems.iter().map(|problem| json!([problem.path, problem.code])).collect::<Vec<_>>();
    assert_eq!(Value::Array(problems.clone()), case.get("problems").cloned().unwrap_or(json!([])));
    let conflicts = result.conflicts.iter()
        .map(|conflict| json!([conflict.kind, conflict.id, if conflict.kept == Side::Disk { "disk" } else { "mine" }])).collect::<Vec<_>>();
    assert_eq!(Value::Array(conflicts), case.get("conflicts").cloned().unwrap_or(json!([])));
    let library = &result.folder.library;
    for (id, notes) in case["notes"].as_object().into_iter().flatten() { assert_eq!(library.fits[id].notes.as_deref(), notes.as_str(), "{id}"); }
    for (id, name) in case["folders"].as_object().into_iter().flatten() { assert_eq!(library.fits[id].folder.as_deref(), name.as_str()); }
    if case["characters"].is_object() {
        let names = library.characters.iter().map(|(id, item)| (id.clone(), json!(item.name))).collect::<serde_json::Map<_, _>>();
        assert_eq!(Value::Object(names), case["characters"]);
    }
    for (key, value) in case["extra"].as_object().into_iter().flatten() { assert_eq!(&library.extra[key], value); }
    for (path, value) in case["raw"].as_object().into_iter().flatten() { assert_eq!(after[path], value.as_str().unwrap()); }

    let again = sync_directory(&folder.0, Some(&result.folder), library, Prefer::Disk).unwrap();
    assert!(again.written.is_empty() && again.removed.is_empty() && again.conflicts.is_empty(), "saving again changed {:?}", again.written);
    if problems.is_empty() { assert_eq!(&open_directory(&folder.0).unwrap().library, library); }
}

#[test]
fn shared_folder_cases() {
    let cases = fixture("folder.json");
    let failed = cases.as_array().unwrap().iter().filter(|case| {
        println!("case: {}", case["name"]);
        std::panic::catch_unwind(|| run(case)).is_err()
    }).map(|case| case["name"].to_string()).collect::<Vec<_>>();
    assert!(failed.is_empty(), "failed: {failed:#?}");
}

#[test]
fn writing_into_an_existing_library_replaces_renamed_fits_and_keeps_others() {
    let folder = Folder::new();
    let mut library = library("library.json");
    write_directory(&folder.0, &library).unwrap();
    library.fits.get_mut("app-basic").unwrap().name = "Renamed".to_owned();
    library.fits.remove("command");
    write_directory(&folder.0, &library).unwrap();
    let back = read_directory(&folder.0).unwrap();
    assert_eq!(back.fits["app-basic"].name, "Renamed");
    assert!(back.fits.contains_key("command"));
    assert_eq!(folder.files().keys().filter(|path| path.contains(".app-basic.")).count(), 1);
}

#[test]
fn directories_left_empty_are_removed_and_nothing_temporary_stays() {
    let folder = Folder::new();
    let mut library = library("library.json");
    let base = sync_directory(&folder.0, None, &library, Prefer::Disk).unwrap().folder;
    assert!(folder.0.join("PvP/Frigates").is_dir());
    library.fits.get_mut("app-basic").unwrap().folder = None;
    fs::write(folder.0.join(".left.exfa-tmp"), "half a fi").unwrap();
    let base = sync_directory(&folder.0, Some(&base), &library, Prefer::Disk).unwrap().folder;
    assert!(folder.0.join("PvP/Frigates/_folder.json").is_file(), "a described set stays when it is empty");
    library.folder_info.clear();
    sync_directory(&folder.0, Some(&base), &library, Prefer::Disk).unwrap();
    assert!(!folder.0.join("PvP").exists());
    assert_eq!(folder.files().keys().filter(|path| path.ends_with(".exfa-tmp")).count(), 1, "only the one that was there");
}

#[test]
fn bytes_that_are_not_text_are_reported_and_kept() {
    let folder = Folder::new();
    write_directory(&folder.0, &library("library.json")).unwrap();
    let broken = folder.0.join("Broken.z.exfa.json");
    fs::write(&broken, [0xff, 0xfe, 0x00]).unwrap();
    let base = open_directory(&folder.0).unwrap();
    assert_eq!(base.problems[0].code, "UNREADABLE");
    let mut mine = base.library.clone();
    mine.fits.get_mut("complex").unwrap().notes = Some("x".to_owned());
    assert_eq!(sync_directory(&folder.0, Some(&base), &mine, Prefer::Disk).unwrap().written.len(), 1);
    assert_eq!(fs::read(&broken).unwrap(), [0xff, 0xfe, 0x00]);
}

#[test]
fn a_folder_that_disappears_is_an_error() {
    let folder = Folder::new();
    let base = sync_directory(&folder.0, None, &library("library.json"), Prefer::Disk).unwrap().folder;
    fs::remove_dir_all(&folder.0).unwrap();
    assert_eq!(sync_directory(&folder.0, Some(&base), &base.library, Prefer::Disk).unwrap_err().code, "FOLDER_MISSING");
    assert!(!folder.0.exists());
}

/// Writes the fixture library for the TypeScript side of the check in scripts/folder-interop.mjs, or reads its answer.
#[test]
#[ignore]
fn interop() {
    let root = PathBuf::from(std::env::var("EXFA_INTEROP_DIR").expect("EXFA_INTEROP_DIR"));
    if std::env::var("EXFA_INTEROP_STEP").as_deref() == Ok("write") {
        sync_directory(&root, None, &library("library.json"), Prefer::Disk).unwrap();
        return;
    }
    let base = open_directory(&root).unwrap();
    assert!(base.problems.is_empty());
    let mut expected = library("library.json");
    expected.fits.get_mut("app-basic").unwrap().name = "From TypeScript".to_owned();
    expected.characters.retain(|_, item| item.builtin != Some(true));
    expected.damage_patterns.retain(|_, item| item.builtin != Some(true));
    expected.target_profiles.retain(|_, item| item.builtin != Some(true));
    assert_eq!(base.library, expected);
    let same = sync_directory(&root, Some(&base), &base.library, Prefer::Disk).unwrap();
    assert!(same.written.is_empty() && same.removed.is_empty());
    assert_eq!(to_files(&expected).unwrap().len(), base.texts.len());
}
