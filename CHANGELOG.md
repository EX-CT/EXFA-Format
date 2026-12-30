# Changelog

## 1.7.0 — every text in several languages

- `i18n` everywhere the author writes something: now also on groups, their actors (`label`, `role`) and relations, named choices, relations of fits, history entries, damage patterns, target profiles, scenarios, characters, library fleets and workspaces.
- New: `language` on fits, groups and folders says what language the texts outside of `i18n` are in. `tag_names` in `i18n` translates tags; `tagName` / `tag_name` reads it.
- `localized` takes an empty translation for a missing one and shows the author's text.
- New: `order` on fits and groups, their place in the folder. `listCollections` sorts by it, then by name. It is shared with a collection or set and stays the user's on updates.
- Groups take `warning`.
- New: `BUILTINS` and `addBuiltins` / `add_builtins`, the records behind the ids `all5`, `uniform`, `none` and the rest, with names in English and Chinese. They were known to the apps only.
- New: `findMistakes` / `find_mistakes` lists what an author probably did not mean: ids used twice, quantities of 0, choices that lead nowhere, `cn` for `zh`. Nothing is refused because of it.
- `docs/levels.md` has the fixed ids, the mistakes and the Chinese terms for words with a fixed meaning.
- `recordDigest` of a group contains `warning` and `i18n`. Nothing changes for groups without them.
- Rust: the types have more fields, so a struct literal needs `..Default::default()`.

## 1.6.0 — collections, variants, versions, alternatives

- New: [`docs/levels.md`](docs/levels.md), how a library is organised: collection, set, fit, main and variants, versions, alternatives, with a description on every level.
- `exfa/fit@1` takes `main`, `variants`, `versions`, `relations`, `warning` and `i18n`. Older programs keep them and show the main.
- `exfa/folder@1` describes a collection or set. It is `_folder.json` in the directory and `library.folder_info` in memory.
- Alternatives: the first option is the author's choice; options take `state`, `mutation`, `side_effects`, `reason` and `note`; implants, boosters and fighters can have alternatives.
- `variant_id` next to `fit_id` in group actors, `projected_fits` and scenario targets. A missing variant is reported as `VARIANT_MISSING` and never replaced by the main.
- `resolve` takes `variant`, `version` and `picks` besides `branch`. Rust: `ResolveOptions` has more fields, so a struct literal needs `..Default::default()`.
- Packages can hold a whole collection or set: root kind `folder`, `packageFolder` / `package_folder`. Fits, folders and descriptions are installed where they were; what the user arranged stays.
- **Behaviour change:** choosing among alternatives is not a change. It makes no history entry, and `recordDigest` compares the fit with every first option. The digest of a fit in which another option was chosen differs from 1.5; such a fit, installed from a site with 1.5, counts as changed by the user and is left alone.
- **Behaviour change:** an option without `mutation` puts a plain item in the place of a mutated one, instead of keeping the rolled values under another type. `active` drones follow the quantity of the option.
- Rust: `apply_branch`, `apply_picks`, `add_alternative` and the rest of the functions for alternatives, which only TypeScript had.
- `exfa/series@1` is superseded. It is still read, kept and written.
- `fixtures/levels.json` holds the cases both implementations run (`ts/scripts/gen-levels-fixtures.mjs`).

## 1.5.0 — series and who changed what

- New: [`docs/series.md`](docs/series.md). `exfa/series@1` documents hold fits that belong together, which was made from which and why, and relations to other series, fits and groups. They are in `library.series` (optional in TypeScript) and in `series/<id>.json` of a library folder. `newSeries` / `new_series`, `seriesOf` / `series_of`.
- History entries take `by`, who made the changes; absent means the user. `recordHistory` and `restoreHistory` accept it, and somebody else's change starts a new entry at once instead of joining the ten-minute round.
- Rust: `record_history` and `restore_history`, with the rules of the TypeScript functions.
- `LibraryFolder` has `seriesPaths` / `series_paths`. A file in `series/` that cannot be read is reported and left alone, like any other.

## 1.4.1 — whole numbers in Rust requests

- Fixed: Rust `resolve`, `compile_group` and `lower_group` wrote whole amounts as `2.0`. The engine refuses that, so every ship on which two or more identical ships projected something had no result. TypeScript was not affected.

## 1.4.0 — the library folder and sharing

- New: [`docs/library-folder.md`](docs/library-folder.md), the rules for keeping a library in a folder, with `openFolder` / `syncFolder` / `readFolder` / `planFolder` / `mergeLibraries` and the Rust `open_directory` / `sync_directory` / `read_folder` / `plan_folder` / `merge_libraries`.
- Saving writes only what changed, takes over changes made outside, reports conflicts instead of overwriting, and never touches files it cannot read.
- Fixed: renaming or moving a fit left its old file behind, and reading the folder could bring the old version back. Deleted fits came back the same way.
- Fixed: Rust `write_directory` could leave half a file after a crash.
- Fixed: file names that Windows refuses (`CON`, dots at the end, `*` in an id), names too long for Linux, and names cut in the middle of an emoji. Paths that differ only in case no longer overwrite each other.
- **Behaviour change:** groups are stored in `groups/<id>.json` only; the index no longer repeats them. Old folders are still read.
- **Behaviour change:** `write_directory` and `sync*` do not store built-in records, and `write_directory` keeps fits that are only in the folder.
- **Behaviour change:** `fromFiles` reports broken JSON as a `FormatError`, refuses packages and later versions, and prefers the later `modified` of two files with one id.
- New: [`docs/sharing.md`](docs/sharing.md), the rules for sharing fits as files, on fit sites and through links: `sharePackage` / `cleanPackage` / `checkPackage` / `parsePackage` / `installPackage` and the same in Rust (`share_package`, …).
- A shared package holds no folder, edit history, dates, unknown fields or character data; skill levels go along only when asked for.
- Packages may carry `publication` (id, revision, addresses, author, license); installed fits and groups remember it in `origin`, which allows updates without duplicates and never overwrites what the user changed.
- New: `packageDigest`, `recordDigest` and `loadoutKey` to compare content, with the same result in TypeScript and Rust. Groups may have `tags`, `created` and `modified`.
- Rust: new dependency `sha2`; `serde_json` reads numbers exactly (`float_roundtrip`).
- `fixtures/sharing.json` holds the sharing cases both implementations run (`ts/scripts/gen-sharing-fixtures.mjs`).
- `fixtures/folder.json` holds the folder cases both implementations run (`ts/scripts/gen-folder-fixtures.mjs`).

## 1.3.0 — fleets, opponents and correct group results

- Group actors take `side` (`friendly` / `hostile`) and `count` (N identical ships in one batch entry).
- New relation kind `attack`: the target, with everything projected on it and its boosters, becomes a damage scenario of the attacker. `params`, `settings` and `resist_mode` are the engine's scenario inputs; `apply_projected` defaults to `false` because webs and painters are `project` relations.
- `summarizeGroup` / `summarize_group` add up an engine BatchResponse: totals per side, and incoming damage, sustained repair and an estimated time to kill per attacked ship. `lowerGroup` / `lower_group` do the same lowering as `compileGroup` for hosts that already hold FitRequests.
- `compileGroup` also returns `actors`, `attacks` and structured `diagnostics`; `issues` stays (error and warning messages).
- Fixed: the result depended on the order of `command` and `project` relations. Commands now always apply first.
- Fixed: mutual projections nested without limit (12 ships projecting on each other: 45 MB request, now 0.15 MB).
- Fixed: a fit used as a scenario target lost what is projected on it and its boosters.
- Now reported: items or attackers assigned to more targets than there are ships (`area: true` marks items that hit every target), fields without effect on a relation, commands across sides, self targets, bad counts and amounts.
- **Behaviour change:** inside a group only the group's relations connect ships. A fit document's own booster / projected-fit links and its library fleets are no longer pulled in (reported as `LINKS_IGNORED`). A relation without `amount` uses every ship of its source.
- `fixtures/groups.json` holds the group cases both implementations are tested against (`ts/scripts/gen-group-fixtures.mjs`).

## 1.2.0 — remove the compute envelope

- Remove the `exfa/compute@1` / `exfa/compute-result@1` envelope: the `computeRequest` / `compute_request` helpers, the `Compute*` TypeScript types and `schema/compute.schema.json`. The engine no longer has a `compute` entry; use `resolve` (a fully resolved FitRequest) with the engine's `calc`, or `batch`.
- `compileGroup` now returns a plain engine BatchRequest, `{ batch_version: 1, fits: [{ id, label, fit }] }`, instead of an envelope-wrapped one (**breaking**: read `request.fits`, not `request.batch.fits`).
- Shorthand defaults (skill presets, module states) are a Format concern; they are not part of this release.

## 1.1.0 — next-stage compute media

- Add `exfa/compute@1` request envelopes (`computeRequest`), `exfa/group@1` documents (`newGroup`, `compileGroup` lowering to `batch.fits` with `project`/`command` relations and per-item `select`), and `exfa/package@1` exchange packages (`packageFit`, `packageGroup`, `mergePackage`) plus the `exfa/workspace@1` type.
- Fit documents accept optional `id` on modules/drones/fighters/cargo; `resolve` passes them through to emitted FitSpecs so engines can apply projected-fit `select` whitelists.
- Libraries gain a `groups` map (required, `{}` default); the library index carries it and each group also serializes to `groups/<id>.json`.

## 1.0.0 — 2026-10-06

- Define versioned fit documents, libraries, scenarios, and the shared directory layout.
- Add deterministic request resolution, alternatives and branches, history, and legacy library migration.
- Publish the TypeScript package and Rust crate with shared JSON fixtures.
