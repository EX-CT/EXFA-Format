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
- Fits and groups with an `order`, a number, come first in their folder, lower ones before higher ones; the others follow by name. A program that lets
  the author arrange a folder numbers everything in it. Moving a fit elsewhere SHOULD drop its `order`.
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
| `language`, `i18n` | §6 |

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
| `notes` | fit, `main`, variant, version, folder, group and its relations | plain text; line breaks are kept |
| `warning` | fit, `main`, variant, group | what goes wrong if you do not know it. Shown so that it is not missed |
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

## 6. Languages

Every text an author writes can be there in several languages. `name`, `notes`, `warning`, `note`, `label` and `role` are in the author's own; `i18n`
holds the same fields in others, by BCP 47 tag, and only those that are translated:

```json
"name": "Paladin DPS", "notes": "Armor DPS for headquarters.", "tags": ["armor"], "language": "en",
"i18n": { "zh": { "name": "火力帕拉丁", "notes": "总部用的装甲输出", "tag_names": { "armor": "装甲" } } }
```

| `i18n` is on | for |
|---|---|
| folder | `name`, `notes` |
| fit, `main`, variant, version | `name`, `notes`, `warning`, and `tag_names` on the fit |
| alternative, option, named choice (`branches`), relation, history entry | `name`, `note` |
| group (fleet) | `name`, `notes`, `warning`, `tag_names` |
| actor of a group | `label`, `role` |
| relation of a group | `notes` |
| damage pattern, target profile, scenario, character, library fleet, workspace | `name`, and `notes` where there are some |

- `language` on a fit, group or folder says which language the texts outside of `i18n` are in, for everything in that document. It is optional, but a
  program in which people write SHOULD set it: only with it another program knows whether a text without translation is English or Chinese.
- **Reading:** `localized(record, 'zh-CN')` looks for `zh-CN`, then `zh`, then takes the author's text. An empty text counts as missing. The result is
  for showing, not for saving. It is for one record; a variant, option or actor is another one.
- **Writing:** a text in the document's own `language` goes into the field itself, one in any other language into `i18n`. A program MUST keep languages it does not show.
- **Tags** are the same word in every language, so that a filter finds all of them. `i18n.<tag>.tag_names` says what a tag is called; `tagName(record, tag, 'zh')` finds it.
- The tag for Chinese is `zh`; `zh-Hans` and `zh-TW` are for texts that differ. `cn` is a country and does not work.
- Names of ships and items are not in the file. They come from the game data by `type_id`, in every language it has.

Words with a fixed meaning are written in English in the file and translated by the program:

| | English | 中文 |
|---|---|---|
| levels | Collection, Set, Fit, Main, Variant, Version, Alternative, Fleet | 合集、组、配置、主体、变体、历史版本、可替代、舰队 |
| `reason` | `budget`, `skills`, `upgrade`, `situation` | 省钱、技能不够、升级、看情况 |
| `kind` of a relation (§5) | `counters`, `supports`, `replaces`, `related` | 克制、支援、替代、相关 |
| `side` | `friendly`, `hostile` | 我方、敌方 |
| `state` | `offline`, `online`, `active`, `overheated` | 离线、在线、启动、超载 |
| `slot` | `high`, `mid`, `low`, `rig`, `subsystem`, `service` | 高槽、中槽、低槽、改装件、子系统、服务槽 |

## 7. Fixed ids

`refs` points to records of the library by id. These ids mean the same everywhere and need no record in the file:

| field | id | English | 中文 | |
|---|---|---|---|---|
| `character_id` | `all5` | All skills V | 全部技能 5 级 | what to write when you do not know |
| | `all4` | All skills IV | 全部技能 4 级 | |
| | `all0` | No skills | 没有技能 | |
| `damage_pattern_id` | `uniform` | Uniform | 平均伤害 | what to write when you do not know |
| | `em` `thermal` `kinetic` `explosive` | EM, Thermal, Kinetic, Explosive | 电磁、热能、动能、爆炸 | only this damage |
| `target_profile_id` | `none` | Ideal target | 理想目标 | what to write when you do not know: everything hits, no resists |
| | `frigate` | Frigate | 护卫舰 | 35 m, 400 m/s, no resists |
| | `cruiser` | Cruiser | 巡洋舰 | 125 m, 250 m/s, no resists |
| | `battleship` | Battleship | 战列舰 | 400 m, 100 m/s, no resists |
| | `uniform-50` | Uniform 50% resists | 各项抗性 50% | 125 m, 200 m/s |
| `scenario_ids` | `orbit-10k` | Frigate orbiting at 10 km | 护卫舰 10 km 环绕 | |

`BUILTINS` has the records. A library folder does not contain them, so a program MUST call `addBuiltins(library)` after opening one and before `resolve`;
otherwise `all4` is calculated as `all5` and `em` as `uniform`. A record of the user with the same id wins.
Ids that begin with `sde:` or `pyfa:` are presets that a program brings along; one that does not have them treats them as `uniform` or `none`.

## 8. Mistakes

`findMistakes(library)` lists what the author probably did not mean, each with a `code` and the `path` to it. Editors SHOULD show the list while somebody writes, and sites
when somebody uploads. A mistake never keeps a file from being read; what must be refused from strangers is in [`sharing.md`](sharing.md) §7.

| code | |
|---|---|
| `NO_NAME` | a fit, variant, version, named choice or group without a name |
| `NO_ITEM` | a `type_id` of 0 |
| `BAD_QUANTITY` | less than one, a fraction, or more drones active than there are |
| `DUPLICATE_ID` | two items, variants, versions, alternatives, … in the same list have one id |
| `UNKNOWN_ALTERNATIVE` | an `alt_id` without its alternative |
| `TOO_FEW_OPTIONS` | an alternative with fewer than two options |
| `BAD_PICK` | a named choice picks an alternative or option that is not there |
| `UNKNOWN_BRANCH` | `active_branch` names a choice that is not there |
| `MISSING_RECORD` | a fit, variant, actor, character, pattern, profile or scenario that is not there |
| `BAD_LANGUAGE` | a language tag that is none, such as `cn` for `zh` |

## 9. Older files

Nothing has to be converted: a fit without `variants` is a main and nothing else. Format package 1.5 and older keep all of this, but show only
the main; they also calculate the main where a group names a variant. Series ([`series.md`](series.md)) are superseded by variants and relations.
`language`, `order` of fits and groups, and `i18n` on groups, actors, named choices, relations and shared records are from 1.7; older programs keep
them and show the author's text, sorted by name.
