//! Runs fixtures/levels.json; ts/test/levels.test.ts runs the same cases and says what they have to mean.
use exfa_format::{
    add_alternative, add_builtins, add_variant, apply_picks, branch_diverged, canonical_text, current_picks, default_fit, find_mistakes, from_files, list_collections, localized,
    move_folder, picks_for, put_loadout, record_digest, record_history, release_version, remove_option, resolve_with_options, restore_version,
    select_loadout, tag_name, to_files, AlternativeOption, FitDocument, FolderInfo, FormatError, Library, Picks, ReleaseOptions, ResolveOptions,
};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use std::path::Path;

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures/levels.json");
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}
fn list(value: &Value) -> &Vec<Value> {
    value.as_array().unwrap()
}
fn read<T: DeserializeOwned>(value: &Value) -> T {
    serde_json::from_value(value.clone()).unwrap()
}
fn string(value: &Value) -> Option<String> {
    value.as_str().map(str::to_owned)
}
fn same(got: impl Serialize, expected: &Value, name: &Value) {
    assert_eq!(canonical_text(&json!(got)), canonical_text(expected), "{name}");
}
fn outcome<T: Serialize>(result: Result<T, FormatError>) -> Value {
    result.map_or_else(|error| json!({ "error": error.code }), |value| json!(value))
}
fn options(value: &Value) -> ResolveOptions {
    ResolveOptions {
        variant: string(&value["variant"]), version: string(&value["version"]), branch: string(&value["branch"]),
        picks: if value["picks"].is_null() { Picks::new() } else { read(&value["picks"]) },
    }
}

#[test]
fn select() {
    for case in list(&fixture()["select"]) {
        same(outcome(select_loadout(&read(&case["doc"]), &options(&case["options"]))), &case["expected"], &case["name"]);
    }
}

#[test]
fn choices() {
    for case in list(&fixture()["choices"]) {
        let document: FitDocument = read(&case["doc"]);
        same(default_fit(&document.fit, &document.alternatives), &case["fit"], &case["name"]);
        same(current_picks(&document), &case["picks"], &case["name"]);
        same(picks_for(&document, "budget"), &case["budget"], &case["name"]);
        assert_eq!(json!(record_digest(&document)), case["digest"], "{}", case["name"]);
    }
}

fn play(document: &mut FitDocument, step: &Value) -> Result<(), FormatError> {
    let variant = step["variant"].as_str();
    let mut view = select_loadout(document, &options(&json!({ "variant": variant })))?;
    let (now, before) = (step["now"].as_str().unwrap_or_default(), view.fit.clone());
    match step["op"].as_str().unwrap() {
        "variant" => {
            *document = add_variant(document, step["name"].as_str().unwrap(), variant, string(&step["id"]))?;
            return Ok(());
        }
        "release" => {
            let options = ReleaseOptions { name: string(&step["name"]), notes: string(&step["notes"]), by: string(&step["by"]), now: Some(now.to_owned()), id: string(&step["id"]) };
            view = release_version(&view, options);
        }
        "restore" => view = restore_version(&view, step["version"].as_str().unwrap(), now, step["by"].as_str())?,
        "edit" => {
            let mut fit = json!(view.fit);
            for (key, value) in step["fit"].as_object().unwrap() { fit[key] = value.clone(); }
            view.fit = read(&fit);
            record_history(&before, &mut view, now, None);
        }
        "pick" => {
            view = apply_picks(&view, &read(&step["picks"]));
            record_history(&before, &mut view, now, None);
        }
        "alternative" => {
            let options = list(&step["options"]).iter().map(|item| match item.as_u64() {
                Some(type_id) => AlternativeOption { type_id, ..AlternativeOption::default() },
                None => read(item),
            }).collect();
            let target = &step["target"];
            view = add_alternative(&view, target["list"].as_str().unwrap(), target["index"].as_u64().unwrap() as usize, options, string(&step["id"]))?;
        }
        _ => view = remove_option(&view, step["alternative"].as_str().unwrap(), step["index"].as_u64().unwrap() as usize),
    }
    *document = put_loadout(document, variant, &view)?;
    Ok(())
}

#[test]
fn steps() {
    for case in list(&fixture()["steps"]) {
        let mut document: FitDocument = read(&case["doc"]);
        for step in list(&case["steps"]) { play(&mut document, step).unwrap(); }
        same(&document, &case["expected"], &case["name"]);
    }
}

#[test]
fn places() {
    let fixture = fixture();
    for case in list(&fixture["places"]) {
        same(list_collections(&read(&case["library"])), &case["expected"], &case["name"]);
    }
    for case in list(&fixture["moves"]) {
        let before: Library = read(&fixture["places"][1]["library"]);
        let mut library = before.clone();
        let result = move_folder(&mut library, case["from"].as_str().unwrap(), case["to"].as_str().unwrap());
        if result.is_err() { assert_eq!(library, before); }
        same(outcome(result.map(|()| library)), &case["expected"], &case["name"]);
    }
}

#[test]
fn requests() {
    let fixture = fixture();
    let library: Library = read(&fixture["library"]);
    for case in list(&fixture["requests"]) {
        same(outcome(resolve_with_options(&library, case["id"].as_str().unwrap(), options(&case["options"]))), &case["expected"], &case["options"]);
    }
}

#[test]
fn texts() {
    for case in list(&fixture()["texts"]) {
        let shown = localized(&read::<FitDocument>(&case["record"]), case["language"].as_str().unwrap());
        assert_eq!((json!(shown.name), json!(shown.notes.unwrap_or_default())), (case["name"].clone(), case["notes"].clone()), "{}", case["language"]);
    }
}

#[test]
fn tags_and_mistakes() {
    let fixture = fixture();
    for case in list(&fixture["tags"]) {
        let i18n: Option<exfa_format::types::Translations> = read(&case["record"]["i18n"]);
        assert_eq!(tag_name(i18n.as_ref(), case["tag"].as_str().unwrap(), case["language"].as_str().unwrap()), case["name"], "{case}");
    }
    for case in list(&fixture["mistakes"]) {
        assert_eq!(json!(find_mistakes(&read(&case["library"]))), case["expected"], "{}", case["name"]);
    }
}

#[test]
fn built_in_records_are_added_once() {
    let mut library = Library::default();
    library.damage_patterns.insert("em".to_owned(), read(&json!({ "id": "em", "name": "mine", "em": 1, "thermal": 0, "kinetic": 0, "explosive": 0 })));
    add_builtins(&mut library);
    assert_eq!((library.damage_patterns["em"].name.as_str(), library.damage_patterns.len(), library.characters.len()), ("mine", 5, 3));
    assert_eq!(localized(&library.target_profiles["none"], "zh-CN").name, "理想目标");
}

#[test]
fn a_choice_outside_the_active_set_is_noticed() {
    let paladin: FitDocument = read(&fixture()["select"][0]["doc"]);
    let cheap = select_loadout(&paladin, &options(&json!({ "branch": "cheap" }))).unwrap();
    let with = |id: &str, index: usize| branch_diverged(&apply_picks(&cheap, &Picks::from([(id.to_owned(), index)])));
    assert_eq!((branch_diverged(&cheap), with("gun", 1), with("implant", 0)), (false, false, true));
    assert_eq!(add_alternative(&paladin, "modules", 99, Vec::new(), None).unwrap_err().code, "ITEM_NOT_FOUND");
    assert_eq!(add_alternative(&paladin, "ship", 0, Vec::new(), None).unwrap_err().code, "ITEM_NOT_FOUND");
}

#[test]
fn files_go_out_and_come_back_with_everything() {
    let fixture = fixture();
    let mut library: Library = read(&fixture["library"]);
    library.fits.get_mut("p").unwrap().folder = Some("Incursion/TLA".to_owned());
    library.fits.get_mut("p").unwrap().relations = read(&json!([{ "id": "r", "kind": "counters", "target": { "kind": "fit", "id": "x", "variant_id": "y" } }]));
    library.folder_info.insert("Incursion/TLA".to_owned(), FolderInfo { format: "exfa/folder@1".to_owned(), order: Some(1.0), ..FolderInfo::default() });
    let files = to_files(&library).unwrap();
    let info = files.iter().find(|file| file.path == "Incursion/TLA/_folder.json").unwrap();
    assert!(info.text.contains("\"order\": 1") && !info.text.contains("1.0"));
    assert_eq!(from_files(&files).unwrap(), library);
}
