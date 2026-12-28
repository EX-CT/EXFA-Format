# How a library is organised

Since format package 1.6. MUST and SHOULD are used as in RFC 2119. Where the files are is in
[`library-folder.md`](library-folder.md), how to give them to others in [`sharing.md`](sharing.md).

```text
Collection            Incursion                     合集
└ Set                 TLA                           组
  └ Fit               Paladin DPS                   配置
    ├ Main            the fit as it is flown        主体
    │ ├ Version       V1, V2                        历史版本
    │ └ Alternative   navy cap recharger or T2      可替代
    └ Variant         Navy Bastion                  变体
      ├ Version
      └ Alternative
```

The first two levels say where a fit is. The rest is the fit itself and moves with it: only fits are moved.

| what changes | it is |
|---|---|
| one item for another in the same place, the ship is flown the same way | an **alternative** |
| several items, or how the ship is flown | a **variant** |
| the same thing, improved later | a **version** |
| another hull, or another purpose | another **fit** |

In code and in English the second level is a *set*, because a *group* (`exfa/group@1`) is a fleet with its opponents.

## 1. Collections and sets

A collection is the first part of the `folder` of a fit, a set is the rest: `Incursion/TLA`.

- A fit is in one place. It MAY be directly in a collection, or in none ("unsorted"). What cuts across places is a tag.
- Programs offer two levels and MUST NOT create deeper folders. Deeper ones that exist stay as they are: `PvP/Frigates/Fast` is
  the set `Frigates / Fast` of the collection `PvP`.
- A collection or set can have a description, an `exfa/folder@1` document in `library.folder_info`, with the folder as its key:

```json
{ "format": "exfa/folder@1", "name": "TLA", "notes": "What TLA asks for in headquarters sites.", "order": 1,
  "i18n": { "zh": { "notes": "TLA 总部要求的配置" } } }
```

| field | |
|---|---|
| `name` | how the name is written. Only needed for characters a directory cannot have (`PvE: L4`), or for `i18n`. When the directory was renamed and no longer fits the name, the directory is right |
| `notes` | the description |
| `order` | a number; places are sorted by it, then by name. Without it they come last |
| `i18n` | §6 |

The key `""` describes the whole library. A folder with a description exists even without fits.
`listCollections` gives the whole tree. `moveFolder` renames or moves a collection or set with everything in it; moving a set into its own
collection dissolves it.

## 2. Fit, main and variants

The document `exfa/fit@1` is the fit. `name`, `notes` and `warning` say what it is for and hold for all of it. `fit`, `alternatives`,
`branches`, `history` and `versions` at the top are the **main**; each entry of `variants` has its own.

```json
{
  "format": "exfa/fit@1", "id": "8f2c", "name": "Paladin DPS", "notes": "Armor DPS for headquarters.",
  "warning": "Needs five remote reps.",
  "main": { "notes": "Bastion only when nothing else shoots at you." },
  "fit": {}, "alternatives": [], "branches": [], "history": [], "versions": [],
  "variants": [
    { "id": "navy", "name": "Navy Bastion", "notes": "More range, less tank.",
      "fit": {}, "alternatives": [], "branches": [], "history": [], "versions": [] }
  ]
}
```

| field | on | |
|---|---|---|
| `notes` | fit, `main`, variant, version, folder | plain text; line breaks are kept |
| `warning` | fit, `main`, variant | what goes wrong if you do not know it. Shown so that it is not missed |
| `main` | fit | `name`, `notes`, `warning` and `i18n` of the main. Without a name programs write "Main" |
| `variants` | fit | in the order the author wants |

- A variant is a complete fit, not a difference: changing the main does not change it. What is different is found by comparing.
- `id` of a variant is unique in its fit and never used again. The main has no id.
- A variant SHOULD have the hull of the main.
- Character, damage pattern, target profile, scenarios and links (`refs`, `links`) belong to the fit and hold for all variants.
- Numbers do not belong in notes. Programs calculate them, and a written "1675 DPS" is wrong after the next change.

**Referring to a variant.** An actor of a group, a link in `projected_fits` and a scenario target name a fit with `fit_id`; a `variant_id`
next to it means that variant, without it the main. A variant that is not there is treated like a fit that is not there; the main MUST NOT
be used in its place. `booster_fit_ids` and library fleets always mean the main; a group can use any variant.

`selectLoadout(doc, { variant })` gives a document whose main is the variant, so everything that works on a fit works on a variant.
`putLoadout` writes it back.

## 3. Versions and history

| | `history` | `versions` |
|---|---|---|
| made | by the program, before each round of changes | by the user, when something is finished |
| kept | the last 50 | all, until the user deletes one |
| for | undoing | saying "fly V2"; comparing V1 with V2 |
| shared | never | yes |

```json
{ "id": "k1", "name": "V1", "at": "2026-12-28T10:00:00.000Z", "notes": "first one that held in HQ", "fit": {}, "alternatives": [], "branches": [] }
```

- A version is a complete copy and MUST NOT change afterwards; its `name` and `notes` MAY be corrected.
- The default name is `V` and the next number. Numbers are not used twice, also after a version was deleted from the middle.
- The main and each variant count their own versions. Oldest first.
- Going back to a version puts the present fit into `history` first.
- Programs SHOULD show both in one list, with versions standing out.

## 4. Alternatives

An alternative is a place in the fit where one of several items can be. It is part of the fitting window: whoever opens the fit can switch,
and the numbers follow.

```json
"alternatives": [
  { "id": "cap", "options": [
      { "type_id": 35659 },
      { "type_id": 2032, "reason": "budget", "note": "3 % less capacitor" } ] },
  { "id": "implant", "list": "implants", "options": [ { "type_id": 33525 }, { "type_id": 33516, "reason": "budget" } ] }
]
```

- **The first option is the author's choice**, the others are what may replace it.
- Items that belong to an alternative carry its id: `alt_id` on modules, drones, fighters and cargo. Several items with the same `alt_id` switch together.
- Implants and boosters have no `alt_id`. Their alternative has `list` (`implants` or `boosters`) and means the item there that is one of the options.
- An option can give `type_id`, `charge_type_id`, `state`, `mutation` (modules, drones), `quantity` (drones, fighters, cargo), `side_effects` (boosters). What it leaves out is as in the first
  option; what the first leaves out as well stays as it is. The first option MUST name what any other one names. `mutation` and `side_effects`
  are never taken over: an option without them is the plain item without side effects.
- `reason` says why one would switch: `budget` (cheaper), `skills` (fewer skills needed), `upgrade` (better and dearer), `situation` (for other
  circumstances). Other words may be used and are shown as written. `note` says more. `name` and `note` of the alternative itself name the place.

**Choosing is not changing.** `fit` holds the options chosen at the moment. A document in which only other options are chosen counts as unchanged: nothing
goes into `history`, and an installed fit is still "not changed by you". `defaultFit(doc)` is the fit with every first option, and that is what is compared.
An item that is none of the options was changed by hand; it stays and counts as a change.

`branches` are named sets of choices ("budget"): `picks` maps the id of an alternative to the position of an option. A program that removes or moves an
option MUST correct the picks; `removeOption` does. For a reason no set is needed: `picksFor(doc, 'budget')` takes the first option with that reason everywhere.
The name `branches` is from format package 1.0; it has nothing to do with variants.

## 5. Relations

What a fit has to do with other fits and fleets:

```json
"relations": [ { "id": "1", "kind": "counters", "target": { "kind": "fit", "id": "91af" }, "note": "kite them, they have no range" } ]
```

`target.kind` is `fit` (with `variant_id` if one is meant) or `group`. A relation is written on one side only; programs show it on both.

| kind | meaning | from the other side |
|---|---|---|
| `counters` | made to beat the target | is countered by |
| `supports` | flies with the target and helps it | is supported by |
| `replaces` | used in place of the target | is replaced by |
| `related` | anything else; see `note` | is related to |

Other words may be used and MUST be kept. Targets that do not exist are not shown and MUST be kept. Relations are the user's own notes: they are not
shared, and they do not count as a change of the fit.

## 6. Other languages

`name`, `notes`, `warning` and `note` are in the language of the author. `i18n` holds the same fields in others, by BCP 47 tag:

```json
"name": "Paladin DPS", "i18n": { "zh": { "name": "火力帕拉丁" } }
```

It MAY be on the fit, `main`, variants, versions, alternatives, options and folders. What a language does not have is shown as the author wrote it.
`localized(record, 'zh-CN')` looks for `zh-CN`, then `zh`.

## 7. Older files

Nothing has to be converted: a fit without `variants` is a main and nothing else. Format package 1.5 and older keep all of this, but show only
the main; they also calculate the main where a group names a variant. Series ([`series.md`](series.md)) are superseded by variants and relations.
