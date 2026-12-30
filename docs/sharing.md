# Sharing fits

How a fit, a group or a whole collection leaves one library and gets into another: as a file, through a fit site, or through a link that a
local app opens. `@exfa/format` and `exfa-format` implement these rules (§8); `fixtures/sharing.json` holds the cases
both are tested against. MUST and SHOULD are used as in RFC 2119. How a library is kept on one computer is in
[`library-folder.md`](library-folder.md).

## 1. The package

What is shared is always one `exfa/package@1` document: a `root` (a fit, a group or a folder) and a `library` that holds the root
and everything it refers to. A package can be calculated without anything else.

```json
{
  "format": "exfa/package@1",
  "root": { "kind": "fit", "id": "8f2c…" },
  "library": { "format": "exfa/library@1", "fits": { "8f2c…": {} } },
  "publication": { "id": "k3v9", "revision": 2, "url": "https://site.example/fits/k3v9" }
}
```

- **A collection or set** has the root `{ "kind": "folder", "id": "Incursion/TLA" }`, where `id` is the folder. The package holds every fit and group in it and
  below it, and what they refer to. Only those that are in it have a `folder`; the others came along because they are needed.
  Its title and description are in `library.folder_info`.
- A fit is shared with all its variants, versions and alternatives.
- Title, description and tags of what is shared are `name`, `notes` and `tags` of the root. They are not repeated.
- `sde.build` of the root says for which game data the fit was made.
- A doctrine is a set, or a group when it also says who flies how many of what.
- References to fits or variants that no longer exist are left out. A group whose actor has no fit or variant cannot be shared.
- A package is for one thing that others install and get updates of. To move or back up a whole library, copy its folder; a zip of it is the same thing.
- Results are not part of a package. Whoever shows numbers calculates them.
- File name `<name>.exfa.json`, media type `application/json`.

## 2. What is left out

A library holds things that are nobody else's business. A program MUST bring a package into its **shared form**
before it leaves the computer, and a site MUST do so again with what it receives. Only the fields listed here stay; a field
that is not listed is removed, so new private fields are safe without a change here.
The contents of `fit`, `main`, `actors` and the `relations` of a group stay whole, because an unknown field there may change the numbers; do not keep private data in them.

| record | stays |
|---|---|
| fit | `format` `id` `name` `notes` `warning` `language` `i18n` `tags` `sde` `main` `fit` `refs` `links` `alternatives` `branches` `active_branch` `versions` `variants` `origin`, and an empty `history` |
| variant | `id` `name` `notes` `warning` `i18n` `fit` `alternatives` `branches` `active_branch` `versions`, and an empty `history` |
| version | `id` `name` `at` `notes` `i18n` `fit` `alternatives` `branches` |
| group | `format` `id` `name` `notes` `warning` `language` `i18n` `tags` `actors` `relations` `origin` |
| damage pattern, target profile, scenario | the fields of the schema |
| character | see below |
| `folder` and `order` of a fit or group, folder descriptions | only with a folder as root, and only of that folder and those below it: `format` `name` `notes` `order` `language` `i18n` |
| relations of a fit, library fleets, anything else in the library | nothing |

**Characters** show who somebody is and what they can fly.

- By default (`characters: 'none'`) the user's own characters are left out and the fits refer to `all5` (all skills at V).
- Only when the user asks for it (`characters: 'skills'`) the skill levels go along, as `character-1`, `character-2`, …
  without name, game id and login data.

A program SHOULD show the notes before they are published; people write names and places in them.

## 3. Identity

Three different things are easily mixed up:

| | says | made by |
|---|---|---|
| `id` of a record | which record it is **inside one library or package** | the program that creates it |
| `publication.id` | which publication it is **on one site** | the site |
| digest | whether the **content** is the same | anyone, by calculation |

A record id from outside proves nothing: copies share it, and anybody can choose it. A site MUST NOT use it as a key, and a
program MUST NOT replace a local record because an unrelated package uses the same id.

**Canonical text** for digests: remove object members that are `null`, `[]` or `{}` (inner ones first), then serialize by
RFC 8785 (JSON Canonicalization Scheme). A digest is `sha256:` and the lower-case hex SHA-256 of its UTF-8 bytes.

- **Package digest:** the package without `publication`.
- **Record digest**, to see whether somebody changed a record in their library (§5). Of a fit: the object of its `name`, `notes`, `warning`,
  `i18n`, `fit`, `alternatives`, `branches`, `versions`, `main`, `links`, `refs` without `character_id`, and `variants`; each variant is the object of its `id`, `name`,
  `notes`, `warning`, `i18n`, `fit`, `alternatives`, `branches` and `versions`. Every `fit` in it, except in versions, has the first option of each alternative
  ([`levels.md`](levels.md) §4), so choosing another one is not a change. Of a group: `name`, `notes`, `warning`, `i18n`, `actors` and `relations`. Folder, `order`, `language`, tags, relations and
  the chosen character are the user's own arrangement and do not count. The ids in it are local, so it means nothing elsewhere.
- **Loadout key:** "the same ship with the same things fitted", to find duplicates and variants. It ignores order, ids, states,
  charges, cargo, implants and the rolled values of mutated items. It is the digest of these lines, sorted by bytes and
  joined with `\n`, below a first line `exfa/loadout@1`:

  ```text
  drone <type_id> x<total>
  fighter <type_id> x<total>
  module <slot> <type_id> x<total>
  ship <type_id>
  ```

  A mutated item has ` <base_type_id> <mutaplasmid_type_id>` after its `type_id`.

## 4. Publications

A site adds `publication` to the packages it hands out. It MUST remove one that was uploaded.

| field | |
|---|---|
| `id` | string, unique on the site, never used again |
| `revision` | whole number from 1. A published revision MUST NOT change; an edit is the next revision |
| `url` | the page for people, `https` |
| `package_url` | where the package of the **latest** revision can be read, `https`, readable from other origins (CORS) |
| `author` | `{ "name": … }` as the site shows it |
| `license` | SPDX identifier, if the author chose one |
| `published_at` | time of this revision, RFC 3339 |

`id` is unique per site, so programs compare `id` together with the origin (scheme, host, port) of `url`.

## 5. Origin

A record that came from a publication remembers it in `origin`:

```json
"origin": { "publication": "k3v9", "revision": 2, "record": "8f2c…", "url": "https://site.example/fits/k3v9",
            "package_url": "https://site.example/fits/k3v9.exfa.json", "digest": "sha256:…" }
```

`record` is the id inside the package and `digest` the record digest right after the installation. With that a program can say

- *there is an update*: the package at `package_url` has a higher `revision`;
- *you changed it*: the record digest is no longer `digest`.

`origin` stays when the fit is shared again, so a site can show what a fit is based on. It is a claim, not a proof.

## 6. Installing

Installing MUST NOT change or remove anything the user made. In order:

1. Check the package (§7). A package with problems is refused as a whole.
2. **Characters, patterns, profiles, scenarios:** use the local record if the id is a local built-in, or if one with the same content exists. Otherwise
   add it with a new id. `builtin` from outside is removed.
3. **Fits and groups:**

   | in the library | result |
   |---|---|
   | nothing from this publication and record | added with a new id |
   | installed before, not changed by the user | updated in place: id, folder, character and `created` stay, tags are joined, the previous fit goes into `history` (of the main and of each variant that is still there), relations stay |
   | installed before, and the new one is the same | nothing |
   | installed before, changed by the user | theirs stays; the new one is added beside it |

   A record also counts as changed when it uses a changed one: a fleet in which the user changed a ship is their fleet.
   A package without `publication` (a file from a friend) adds its fits and groups, except those that are already there with the same id
   and content. They keep their id if it is free.
4. Records of step 2 that nothing installed refers to are not added. All references inside the package follow the new ids.

5. **With a folder as root** new fits and groups in it get that folder; those that were installed before stay where the user put them. Folder descriptions are added where
   there is none. The user's own texts about a place are never replaced.

For other roots `folder` is empty. `relations` from outside are dropped. `created` and `modified` are the time of installation. The program SHOULD ask where to put new fits, and MUST ask before
installing something the user did not just choose themself, such as a link opened from a web page.

## 7. Packages from strangers

`checkPackage` finds what would break a program: wrong types, missing or mismatched ids, references to fits or variants that are not
there, ids like `__proto__`, nesting deeper than 32, and more than these amounts:

| | at most |
|---|---|
| file | 2 MiB |
| fits / groups / other records of a kind | 200 / 20 / 200 |
| modules / drones, fighters, cargo, implants, boosters, projected items per fit | 200 / 500 each |
| variants per fit / versions per main or variant | 50 / 100 |
| actors / relations per group | 200 / 1000 |
| id / name / tag / notes | 128 / 200 / 64 / 20,000 characters |

It does not know whether a type id exists or a module fits the ship: the Engine does.

A **site** also:

- checks every upload, then brings it into the shared form itself (§2) and calculates the digests itself;
- calculates the numbers it shows with the Engine and says for which game data and which skills;
- shows names and notes as text, never as HTML;
- answers for a removed publication with `410 Gone`. Installed copies stay with their owners.

A **program** opens only `https` addresses, and the scheme `exfa://install?package=<percent-encoded https address>` for links
from a site to a local app. It shows what it would add and waits for a yes.

## 8. In code

```ts
import { checkPackage, installPackage, loadoutKey, packageDigest, sharePackage } from '@exfa/format';

const pkg = sharePackage(library, { kind: 'fit', id });      // ready to send; or { kind: 'folder', id: 'Incursion/TLA' }
const problems = checkPackage(JSON.parse(text));             // [] = fine; site and program
const result = installPackage(library, pkg);                 // changes library
// result: { root, added, updated, unchanged, kept }
```

```rust
let package = exfa_format::share_package(&library, PackageRootKind::Fit, id, Characters::None)?;
let package = exfa_format::parse_package(&text)?;
let result = exfa_format::install_package(&mut library, &package, &mut InstallOptions::now())?;
```

`cleanPackage` / `clean_package` brings a package that already exists into the shared form. `packageFit`, `packageGroup`, `packageFolder` and
`mergePackage` move records between one person's own libraries and leave nothing out; they are not for sharing.
