//! Runs fixtures/sharing.json; ts/test/share.test.ts runs the same cases.
use exfa_format::{
    canonical_text, check_package, digest, install_package, loadout_key, package_digest, parse_package, record_digest, share_package,
    Characters, Fit, InstallOptions, Library, Package, PackageRootKind,
};
use serde_json::{json, Value};
use std::path::Path;

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures/sharing.json");
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}
fn list(value: &Value) -> &Vec<Value> {
    value.as_array().unwrap()
}
fn read<T: serde::de::DeserializeOwned>(value: &Value) -> T {
    serde_json::from_value(value.clone()).unwrap()
}
fn same(got: &Value, expected: &Value, name: &str) {
    assert_eq!(canonical_text(got), canonical_text(expected), "{name}");
}

#[test]
fn share() {
    let fixture = fixture();
    let library: Library = read(&fixture["library"]);
    for case in list(&fixture["share"]) {
        let characters = if case["characters"] == "skills" { Characters::Skills } else { Characters::None };
        let got = match share_package(&library, read(&case["root"]["kind"]), case["root"]["id"].as_str().unwrap(), characters) {
            Ok(package) => json!({ "package": package, "digest": package_digest(&package) }),
            Err(error) => json!({ "error": error.code }),
        };
        same(&got, &case["expected"], case["name"].as_str().unwrap());
    }
    assert_eq!(library, read(&fixture["library"]));
}

#[test]
fn check() {
    for case in list(&fixture()["check"]) {
        assert_eq!(json!(check_package(&case["value"])), case["problems"], "{}", case["name"]);
        let parsed = parse_package(&case["value"].to_string());
        assert_eq!(parsed.is_ok(), list(&case["problems"]).is_empty(), "{}: {:?}", case["name"], parsed.err());
    }
}

#[test]
fn install() {
    let fixture = fixture();
    for case in list(&fixture["install"]) {
        let name = case["name"].as_str().unwrap();
        let mut library: Library = read(&case["library"]);
        let mut results = Vec::new();
        let counter = std::rc::Rc::new(std::cell::Cell::new(0));
        for (index, step) in list(&case["steps"]).iter().enumerate() {
            if step["install"].is_object() {
                let (now, counter) = (if index == 0 { &fixture["now"] } else { &fixture["later"] }, counter.clone());
                let mut options = InstallOptions {
                    now: now.as_str().unwrap().to_owned(),
                    new_id: Box::new(move || { counter.set(counter.get() + 1); format!("n{}", counter.get()) }),
                };
                let package: Package = read(&step["install"]);
                results.push(match install_package(&mut library, &package, &mut options) {
                    Ok(result) => json!(result),
                    Err(error) => json!({ "error": error.code }),
                });
                continue;
            }
            let mut value = json!(library);
            if step["remove"].is_object() {
                value[step["remove"]["kind"].as_str().unwrap()].as_object_mut().unwrap().remove(step["remove"]["id"].as_str().unwrap());
            } else {
                let set = &step["set"];
                let record = &mut value[set["kind"].as_str().unwrap()][set["id"].as_str().unwrap()];
                for (key, item) in set["values"].as_object().unwrap() {
                    if key == "refs" { record["refs"]["character_id"] = item.clone(); } else { record[key] = item.clone(); }
                }
            }
            library = read(&value);
        }
        same(&json!(results), &case["results"], name);
        same(&json!(library), &case["expected"], name);
    }
}

#[test]
fn loadout_and_digests() {
    let fixture = fixture();
    for case in list(&fixture["loadout"]) {
        let (a, b): (Fit, Fit) = (read(&case["a"]), read(&case["b"]));
        assert_eq!(json!(loadout_key(&a)), case["key"], "{}", case["name"]);
        assert_eq!(json!(loadout_key(&a) == loadout_key(&b)), case["same"], "{}", case["name"]);
    }
    for case in list(&fixture["digests"]) {
        assert_eq!(json!(digest(&case["value"])), case["digest"]);
    }
}

#[test]
fn files_and_defaults() {
    let fixture = fixture();
    let library: Library = read(&fixture["library"]);
    let package = share_package(&library, PackageRootKind::Fit, "a", Characters::None).unwrap();
    // JavaScript writes 587, other programs may write 587.0.
    let text = json!(package).to_string();
    let parsed = parse_package(&format!("\u{feff}{}", text.replace("\"type_id\":587,", "\"type_id\":587.0,").replace("\"type_id\":587}", "\"type_id\":587.0}"))).unwrap();
    assert_eq!(package_digest(&parsed), package_digest(&package));
    assert_eq!(parse_package("{").unwrap_err().code, "NOT_JSON");
    assert_eq!(parse_package(&" ".repeat(exfa_format::MAX_PACKAGE_BYTES + 1)).unwrap_err().code, "TOO_LARGE");

    let mut mine = Library::default();
    let mut value = json!(package);
    value["publication"] = json!({ "id": "p", "revision": 3, "url": "https://site.example/p" });
    let published: Package = read(&value);
    assert_eq!(published.publication().unwrap().revision, 3);
    let result = install_package(&mut mine, &published, &mut InstallOptions::now()).unwrap();
    let fit = &mine.fits[&result.root.id];
    let origin = fit.origin().unwrap();
    assert_eq!((origin.record.as_str(), origin.revision, origin.digest), ("a", 3, record_digest(fit)));
}
