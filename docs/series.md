# Series

**Superseded since format package 1.6** by [variants, versions and relations](levels.md) of a fit and by sets. Files are still read, kept and written, and
`newSeries` / `seriesOf` still work. New programs SHOULD NOT create series.

A series is a set of fits that belong together: one idea, and the versions of it. It says which fit was made from which,
why, and what the whole series has to do with others. It is an `exfa/series@1` document in `library.series`, stored as
`series/<id>.json` in a [library folder](library-folder.md).

```json
{
  "format": "exfa/series@1",
  "id": "7c1e",
  "name": "Hyena webs",
  "notes": "Long webs for a kitchen sink gang. Stay at 40 km, never brawl.",
  "tags": ["pvp"],
  "modified": "2026-12-28T10:00:00.000Z",
  "members": [
    { "fit_id": "a", "note": "the plain one" },
    { "fit_id": "b", "from": "a", "note": "more tank, 4 km less reach" },
    { "fit_id": "c", "from": "b" }
  ],
  "relations": [
    { "id": "1", "kind": "counters", "target": { "kind": "series", "id": "91af" }, "note": "kite them, they have no range" },
    { "id": "2", "kind": "supports", "target": { "kind": "group", "id": "5d0e" } }
  ]
}
```

## Members

- `members` are in the order the author wants to see them. A fit is listed once per series and MAY be in several.
- `from` names the member a fit was made from. Members without `from` are starting points; most series have one. A `from`
  that names no member, the fit itself or something below it counts as absent. Readers MUST NOT loop.
- `note` says why this version exists. What is different is not stored: it follows from comparing the two fits.
- Order, `from` and `note` belong to the series, not to the fit. The fit document does not know its series.

## Relations

A relation goes from the whole series to one `target`: a `series`, a `fit` or a `group`.

| kind | meaning | from the other side |
|---|---|---|
| `counters` | made to beat the target | is countered by |
| `supports` | flies with the target and helps it | is supported by |
| `replaces` | used in place of the target | is replaced by |
| `related` | anything else; see `note` | is related to |

Other words may be used. Readers show a kind they do not know as it is written, and MUST keep it. A relation is written on
one side only; programs show it on both.

## Missing records

Fits, groups and other series may be missing: deleted, or not there yet in a synced folder. Readers leave such members
and relations out of what they show and MUST keep them in the document. A program that deletes a fit for the user removes
it from the series in the same step, and members made from it take over its `from`.

## Sharing

Packages (`exfa/package@1`) do not carry series yet. `sharePackage` leaves them out.
