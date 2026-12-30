//! Digests of shared content (docs/sharing.md §3).
use crate::branches::default_fit_value;
use crate::types::{Fit, Package};
use serde::Serialize;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

/// Keys in the order JavaScript and RFC 8785 use: by UTF-16 code units.
pub(crate) fn sorted_keys(map: &Map<String, Value>) -> Vec<&String> {
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    keys
}

fn is_empty(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Array(items) => items.is_empty(),
        Value::Object(map) => map.values().all(is_empty),
        _ => false,
    }
}

/// `Number.prototype.toString` of ECMAScript, which RFC 8785 asks for.
fn write_number(number: f64, out: &mut String) {
    if number == 0.0 {
        out.push('0');
        return;
    }
    if number < 0.0 {
        out.push('-');
    }
    let scientific = format!("{:e}", number.abs());
    let (mantissa, exponent) = scientific.split_once('e').expect("`{:e}` writes an exponent");
    let digits: String = mantissa.chars().filter(|digit| *digit != '.').collect();
    let exponent: i32 = exponent.parse().expect("`{:e}` writes a whole exponent");
    let count = digits.len() as i32;
    // The number is 0.<digits> * 10^point.
    let point = exponent + 1;
    if count <= point && point <= 21 {
        out.push_str(&digits);
        out.extend(std::iter::repeat('0').take((point - count) as usize));
    } else if 0 < point && point <= 21 {
        out.push_str(&digits[..point as usize]);
        out.push('.');
        out.push_str(&digits[point as usize..]);
    } else if -6 < point && point <= 0 {
        out.push_str("0.");
        out.extend(std::iter::repeat('0').take(-point as usize));
        out.push_str(&digits);
    } else {
        out.push_str(&digits[..1]);
        if count > 1 {
            out.push('.');
            out.push_str(&digits[1..]);
        }
        out.push('e');
        out.push(if exponent < 0 { '-' } else { '+' });
        out.push_str(&exponent.abs().to_string());
    }
}

fn write(value: &Value, out: &mut String) {
    match value {
        Value::Number(number) => write_number(number.as_f64().unwrap_or(0.0), out),
        Value::Array(items) => {
            out.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                write(item, out);
            }
            out.push(']');
        }
        Value::Object(map) => {
            out.push('{');
            let mut first = true;
            for key in sorted_keys(map) {
                if is_empty(&map[key]) {
                    continue;
                }
                if !first {
                    out.push(',');
                }
                first = false;
                out.push_str(&Value::from(key.as_str()).to_string());
                out.push(':');
                write(&map[key], out);
            }
            out.push('}');
        }
        other => out.push_str(&other.to_string()),
    }
}

/// The text digests are made of: no empty members, then RFC 8785.
pub fn canonical_text(value: &Value) -> String {
    let mut out = String::new();
    write(value, &mut out);
    out
}

fn sha256(text: &str) -> String {
    let hash = Sha256::digest(text.as_bytes());
    hash.iter().fold("sha256:".to_owned(), |text, byte| text + &format!("{byte:02x}"))
}

pub fn digest(value: &Value) -> String {
    sha256(&canonical_text(value))
}

pub(crate) fn to_value<T: Serialize>(value: &T) -> Value {
    serde_json::to_value(value).unwrap_or_default()
}

/// Digest of what is shared, without the site's `publication`.
pub fn package_digest(package: &Package) -> String {
    let mut value = to_value(package);
    if let Some(map) = value.as_object_mut() {
        map.remove("publication");
    }
    digest(&value)
}

/// Changes when somebody changes the fit or group in their library; folder, tags, relations, the chosen character and the
/// chosen alternatives do not count.
pub fn record_digest<T: Serialize>(record: &T) -> String {
    record_value_digest(&to_value(record))
}

pub(crate) fn record_value_digest(record: &Value) -> String {
    if record["format"] == "exfa/group@1" {
        return digest(&json!({ "name": record["name"], "notes": record["notes"], "warning": record["warning"], "i18n": record["i18n"], "actors": record["actors"], "relations": record["relations"] }));
    }
    let mut refs = record["refs"].clone();
    if let Some(map) = refs.as_object_mut() {
        map.remove("character_id");
    }
    let own = |record: &Value| {
        json!({
            "name": record["name"], "notes": record["notes"], "warning": record["warning"], "i18n": record["i18n"],
            "fit": default_fit_value(&record["fit"], &record["alternatives"]), "alternatives": record["alternatives"],
            "branches": record["branches"], "versions": record["versions"],
        })
    };
    let mut content = own(record);
    content["main"] = record["main"].clone();
    content["variants"] = record["variants"].as_array().into_iter().flatten().map(|variant| {
        let mut content = own(variant);
        content["id"] = variant["id"].clone();
        content
    }).collect();
    content["links"] = record["links"].clone();
    content["refs"] = refs;
    digest(&content)
}

/// The lines the loadout key is made of.
pub fn loadout_text(fit: &Fit) -> String {
    let value = to_value(fit);
    let mut totals: BTreeMap<String, u64> = BTreeMap::new();
    let mut add = |kind: &str, item: &Value, count: u64| {
        let mutation = match &item["mutation"] {
            Value::Object(mutation) => format!(" {} {}", mutation["base_type_id"], mutation["mutaplasmid_type_id"]),
            _ => String::new(),
        };
        *totals.entry(format!("{kind} {}{mutation}", item["type_id"])).or_default() += count;
    };
    let items = |key: &str| value[key].as_array().cloned().unwrap_or_default();
    for item in items("modules") {
        add(&format!("module {}", item["slot"].as_str().unwrap_or_default()), &item, 1);
    }
    for (key, kind) in [("drones", "drone"), ("fighters", "fighter")] {
        for item in items(key) {
            add(kind, &item, item["quantity"].as_u64().unwrap_or(0));
        }
    }
    let mut lines: Vec<String> = totals.into_iter().map(|(line, total)| format!("{line} x{total}")).collect();
    lines.push(format!("ship {}", value["ship"]["type_id"]));
    lines.sort();
    format!("exfa/loadout@1\n{}", lines.join("\n"))
}

/// The same ship with the same things fitted has the same key, whatever the order, ammunition, cargo or implants.
pub fn loadout_key(fit: &Fit) -> String {
    sha256(&loadout_text(fit))
}
