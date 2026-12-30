# EXFA Format

EXFA Format is the versioned, engine-independent file format for EVE fitting data. It stores a fit's calculable content together with the references and user-facing information needed by the web app, desktop app, and future clients. It also turns a saved fit into the stateless `FitRequest` accepted by EXFA Engine.

The TypeScript package is `@exfa/format` (ES modules); the Rust crate is `exfa-format`. Both implement the same JSON wire shapes and consume shared fixtures. The TypeScript types are normative. Object field names are `snake_case`, IDs are opaque strings, and EVE items are identified by numeric `type_id`; display names are never authoritative.

## The three layers

1. **Fit document — `exfa/fit@1`.** One saved fit. `fit` is the calculable ship and its fitted items. `refs` points to library characters, damage patterns, target profiles, and scenarios. `links` points to booster and projected fits. Variants, versions, alternatives, named sets of choices, bounded history, and app-private `ui` data travel with the document.
2. **Library — `exfa/library@1`.** A collection of fit documents plus shared characters, damage patterns, target profiles, scenarios, fleets, and explicit folders. References use IDs so records can be renamed without changing their identity.
3. **Library folder.** A library on disk: one file per fit, one per group, and `library.exfa.json` for the shared records. [`docs/library-folder.md`](docs/library-folder.md) has the rules for reading and saving it safely, including changes made outside the program. `openFolder`/`syncFolder` (TypeScript) and `open_directory`/`sync_directory` (Rust) implement them; `toFiles`/`fromFiles` use the same layout for zip archives.
4. **Shared package.** One fit, group, or a whole collection or set with everything it needs, for other people and for fit sites. [`docs/sharing.md`](docs/sharing.md) says what is left out, how publications, updates and duplicates work, and what a site checks. `sharePackage`/`checkPackage`/`installPackage` (TypeScript) and `share_package`/`check_package`/`install_package` (Rust) implement it.

## How fits are organised

```text
Collection            Incursion                     合集
└ Set                 TLA                           组
  └ Fit               Paladin DPS                   配置
    ├ Main            the fit as it is flown        主体
    ├ Variant         Navy Bastion                  变体
    ├ Version         V1, V2 of the main and of each variant   历史版本
    └ Alternative     navy cap recharger or T2      可替代
```

Every level can have a description, and every text can be there in several languages, such as English and Chinese. [`docs/levels.md`](docs/levels.md) has the rules,
the ids with a fixed meaning (`all5`, `uniform`, `none`) and the list of mistakes that `findMistakes` finds; `selectLoadout`, `releaseVersion`, `addAlternative`, `applyPicks`, `listCollections`
and `moveFolder` (Rust: the same in `snake_case`) implement them.

For example, a library with a fit in `PvP/Frigates` is stored as:

```text
library.exfa.json
PvP/
  Frigates/
    _folder.json
    Rifter.fit-rifter.exfa.json
Scenarios/
  Command T3D.command-fit.exfa.json
groups/
  home-defence.json
```

## Repository layout

```text
docs/levels.md                  collections, sets, fits, variants, versions, alternatives
docs/library-folder.md          how a library is stored on a computer
docs/sharing.md                 how fits are shared, published and installed
schema/                         JSON Schema draft 2020-12
  fit-document.schema.json      a fit
  group.schema.json             a fleet and its opponents
  folder.schema.json            description of a collection or set
  library.schema.json           all of them together
  library-index.schema.json     library.exfa.json of a library folder
  package.schema.json           a shared package
  scenario.schema.json
  workspace.schema.json
  series.schema.json            superseded
  common.schema.json            what the others use
ts/                             @exfa/format
rust/                           exfa-format
fixtures/                       shared TypeScript and Rust vectors
  engine/                       vendored EXFA Engine request schema (unchanged from v0.2.0 to v0.2.4)
```

## Fit document example

```json
{
  "format": "exfa/fit@1",
  "id": "fit-rifter",
  "name": "Rifter",
  "language": "en",
  "i18n": { "zh": { "name": "裂谷级" } },
  "fit": {
    "ship": { "type_id": 587, "mode_type_id": null },
    "modules": [],
    "drones": [],
    "fighters": [],
    "implants": [],
    "boosters": [],
    "cargo": [],
    "projected": [],
    "fleet_buffs": [],
    "environment": { "effect_type_ids": [], "system_security": null },
    "options": { "factor_reload": false, "spool": 1, "rah": "adapt" }
  },
  "refs": {
    "character_id": "all5",
    "damage_pattern_id": "uniform",
    "target_profile_id": "none",
    "scenario_ids": []
  },
  "links": { "booster_fit_ids": [], "projected_fits": [] },
  "alternatives": [],
  "branches": [],
  "history": []
}
```

Everything shown here is required, except `language`, `i18n` and `mode_type_id`. `all5`, `uniform` and `none` are [fixed ids](docs/levels.md#7-fixed-ids).

## Resolve a fit for the Engine

`resolve(library, fitId, { variant, version, branch, picks })` produces the Engine contract 1.5 request for that fit; without options, for its main as it is. It follows character/profile/scenario references, resolves depth-one booster and projected fits, and applies the chosen alternatives without changing the library. Missing characters fall back to `all5`; dangling optional profile, scenario, booster, or projected-fit references are omitted. An unknown root fit, variant, version, selected branch, or explicit scenario target is reported as a `FormatError`. Nested fits do not recursively include their own projected fits or scenarios; a scenario's target fit keeps its boosters and what is projected on it.

```ts
import { addBuiltins, fromFiles, resolve } from '@exfa/format';

const library = fromFiles(importedFiles);
addBuiltins(library); // all5, uniform, none, …
const request = resolve(library, 'fit-rifter', { branch: 'budget' });
// Send request to the EXFA Engine RPC/CLI.
```

Scenario requests use the Engine's `scenarios[]` contract, including the attacker-speed and angle parameters. `scenarioRequest(library, scenario)` is also available for ad-hoc scenarios that are not saved in the library.

The package also exports `applyBranch`, `captureBranch`, `addAlternative`, `removeAlternative`, and `branchDiverged`; `recordHistory` and `restoreHistory`; `migrate` and `migrateFitDocument`; and the `toFiles`/`fromFiles` layout helpers. The Rust crate exposes typed serde models, `resolve`/`resolve_with_options`, `migrate`, and `read_directory`/`write_directory`.

## Series

`exfa/series@1` (format package 1.5) is superseded by variants and relations and only kept for files that have it. See [`docs/series.md`](docs/series.md).

## Groups

`exfa/group@1` describes a fleet and its opponents. `actors` are fits from the library, or one of their variants (`variant_id`), with an optional `side` (`friendly`, the default, or `hostile`) and `count` (identical ships). `relations` connect them, always from `source` to `targets`:

| kind | meaning | fields |
|---|---|---|
| `command` | the source's bursts boost the targets | none |
| `project` | remote modules, drones and fighters of the source act on the targets | `source_item_ids` (default: all), `amount`, `distance_m`, `area` |
| `attack` | the source's weapons fire at the targets | `amount`, `distance_m`, `params`, `settings`, `resist_mode` |

`compileGroup(library, group)` lowers this into one Engine BatchRequest with one entry per actor; `summarizeGroup(compiled, response)` adds up the results per side and per attacked ship. Rules worth knowing:

- Order does not matter: commands apply first, then projections, then attacks. An attack sees the target with its boosters and everything projected on it.
- `amount` is the number of source ships acting on **one** ship of each target actor (default: the whole stack). The entry of a target stack describes that ship. A stack may project on itself; the ship does not act on itself.
- An item can only act on one ship at a time, so assigning it to more targets than there are source ships is reported. Set `area: true` for burst projectors and smartbombs.
- Effects do not chain: what is projected on a logistics ship does not change what it projects on others. This is an Engine rule and is noted as `SOURCE_EFFECTS_NOT_CHAINED`.
- Inside a group a fit's own booster / projected-fit links and library fleets are not used (`LINKS_IGNORED`).
- `time_to_kill_s` is an estimate: raw hit points divided by damage after one resist layer minus sustained repair.
- Problems never throw. `diagnostics` has code, severity and message; `issues` lists the error and warning messages.

## Use from the App, Engine, and desktop

- **EXFA App** stores `FitDocument` objects and shared records as a `Library`; `migrate` imports its legacy library and backup JSON. The App calls `resolve` before calculating with the Engine.
- **EXFA Engine** consumes the resolved `FitRequest` defined by contract 1.5. The format itself does not call the Engine or depend on an SDE.
- **Local and file-based clients** keep the library in a [library folder](docs/library-folder.md) with `syncFolder` / `sync_directory`, which is safe with synced drives, version control and other programs.
- **Sites and everything that sends fits to other people** follow [`docs/sharing.md`](docs/sharing.md): `sharePackage` before sending, `checkPackage` and `cleanPackage` on receipt.
- **Rust clients** use the `exfa-format` crate for serde types, resolution, and the library folder.

### Engine schema compatibility

The vendored request schema is the exact EXFA-Engine `v0.2.0` schema, which is the same in `v0.2.4`. App `toRequest` emits explicit nulls for some optional fields and uses `hisec`/`wspace`; that schema rejects those nulls and expects `highsec`/`wormhole`. `resolve` preserves the App request shape rather than silently rewriting it. The validation suite checks raw requests against a narrowly widened compatibility schema and checks a normalized view against the unmodified Engine schema. See [`fixtures/engine/README.md`](fixtures/engine/README.md) for the affected fields and the precise deviation.

This is a schema mismatch only: this package does not alter the vendored contract or infer values for absent App fields. Consumers that require strict JSON Schema validation against the unmodified file should normalize the documented nulls and security aliases before validating.

### TypeScript usage

```ts
import { fromFiles, resolve, toFiles } from '@exfa/format';

const library = fromFiles(importedFiles);
const engineRequest = resolve(library, 'fit-rifter');
const exportFiles = toFiles(library);
```

### Rust usage

```rust
use exfa_format::{read_directory, resolve, write_directory};

let library = read_directory("./fits")?;
let request = resolve(&library, "fit-rifter")?;
write_directory("./fits-export", &library)?; // keeps fits that are only in that folder
```

For an App git dependency, the repository-root npm manifest delegates its `prepare` step to the TypeScript package and exposes the generated declarations and ESM entry point:

```json
{
  "dependencies": {
    "@exfa/format": "github:EX-CT/EXFA-Format#v1.7.0"
  }
}
```

The TypeScript source package can also be built and tested directly:

```sh
cd ts
npm ci
npm test
npm run build
npm run schema-validate
```

The Rust crate is standalone:

```sh
cd rust
cargo test
```

## Versioning and migration

`exfa/fit@1`, `exfa/library@1`, and `exfa/library-index@1` identify wire-format versions independently of the package and crate version. Patch releases preserve the v1 data model. A breaking persisted-shape change creates a new `@2` format and an explicit migration path; a reader must reject an unknown future `exfa/library@N` with `UNSUPPORTED_VERSION` rather than silently reinterpret it.

`migrate` accepts v1 libraries, legacy EXFA web libraries, and `eve-fit-web-library` backup wrappers. Missing v1 maps/arrays are normalized to empty collections. Legacy fits are converted to fit documents; unrecognized legacy fit fields are preserved under `doc.ui.legacy`. Unknown fields in current documents and library records are retained during read/write. History snapshots contain prior fit cores only, leave out mere choices among alternatives, are grouped within ten minutes per author (`by`, absent for the user), and retain at most the newest 50 entries.

File names are for people and carry no meaning; how they are made is in [`docs/library-folder.md`](docs/library-folder.md).

## License

The library is distributed under LGPL-3.0-or-later. `LICENSE` contains the LGPL terms and `LICENSE.GPL-3.0` contains the incorporated GPL terms.
