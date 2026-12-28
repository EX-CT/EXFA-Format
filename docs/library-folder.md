# The library folder

How an EXFA library is stored on a computer. Every program that reads or writes such a folder follows these rules:
the web app's folder export, a local app, scripts. `@exfa/format` (`syncFolder`) and `exfa-format` (`sync_directory`)
implement them; `fixtures/folder.json` holds the cases both are tested against. MUST and SHOULD are used as in RFC 2119.

The folder belongs to the user. They may copy it, rename and move files in it, keep it in Git or in a synced drive, and
have two programs open on it. None of that may lose a fit.

## 1. Layout

```text
<library>/
  library.exfa.json              shared records: characters, profiles, scenarios, fleets, folder list
  Merlin.8f2c.exfa.json          a fit
  Incursion/                     a collection
    _folder.json                 what the collection is about
    TLA/                         a set in it
      _folder.json
      Paladin DPS.a71b.exfa.json a fit with its variants and versions
  groups/
    5d0e.json                    a group (fleet and opponents)
  series/
    7c1e.json                    a series of fits (docs/series.md, superseded)
```

What collections, sets, fits, variants and versions are is in [`levels.md`](levels.md).

| file | content |
|---|---|
| `library.exfa.json` | `exfa/library-index@1`: every record without a file of its own |
| `**/*.exfa.json` | one `exfa/fit@1` document each |
| `groups/*.json` | one `exfa/group@1` document each |
| `series/*.json` | one `exfa/series@1` document each |
| `**/_folder.json` | one `exfa/folder@1` document: describes the directory it is in; at the top, the whole library |

- UTF-8 JSON, two-space indent, `\n` line ends, newline at the end. Readers MUST also accept a byte order mark and `\r\n`.
- **The `id` inside the document is its identity.** The file name is only for people; readers MUST NOT take anything from it.
- **The directory is the folder of a fit.** The document does not repeat it. Folders without fits are listed in `folders` of the index, or have a `_folder.json`.
- **A `_folder.json` belongs to its directory**, so it moves along when the user renames or moves the directory. In memory it is in `library.folder_info`, with
  the folder as its key. Programs create at most two levels and read deeper ones.
- Everything has one place. Groups and series are not repeated in the index (format package 1.3 and older did; see §6).
- Key order carries no meaning. Unknown fields MUST be kept.
- Any other file is ignored and MUST be left alone. Directories whose name starts with `.` (`.git`, `.stversions`) are not read.

**What does not belong here:** built-in records of the program (`builtin: true`), settings, caches, prices, game data, and
above all login tokens. People share and sync this folder; the `esi` field of a character holds public information only.

**Where it is.** The user chooses. A local app SHOULD suggest `EXFA` in the user's documents folder and keep its own
settings, caches and secrets in the places the operating system provides for them.

## 2. File names

New files are called `<name>.<id>.exfa.json`, `groups/<id>.json` and `series/<id>.json`. Name and folder parts are made safe for Windows, macOS and Linux:

1. `\ / : * ? " < > |` and control characters become `_`; surrounding spaces are removed.
2. At most 80 characters and at most 120 UTF-8 bytes, cut between characters.
3. Dots at the start and the end become `_`.
4. Names reserved by Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM0`–`COM9`, `LPT0`–`LPT9`, also with an extension) get a leading `_`.
5. An empty name becomes `fit`, an empty folder part `_`.

The id is percent-encoded. Paths that differ only in case are the same path: a directory keeps the spelling it has on
disk, and a file name that is taken gets `~2`, `~3`, … before its extension.

## 3. Reading

A file that cannot be used MUST NOT stop the rest from loading. It is reported and is **protected**: no program may
write or remove it.

| code | meaning |
|---|---|
| `INVALID_LIBRARY_INDEX`, `INVALID_FIT_DOCUMENT`, `INVALID_GROUP`, `INVALID_SERIES`, `INVALID_FOLDER` | not JSON, or not the expected shape |
| `UNREADABLE` | not text, or the system refuses to read it |
| `MISSING_FIT_ID`, `MISSING_GROUP_ID`, `MISSING_SERIES_ID` | the document has no id |
| `UNSUPPORTED_VERSION` | written by a later version (`exfa/fit@2`) |
| `NOT_A_FIT` | another EXFA document, such as a package; import it instead |
| `DUPLICATE_ID` | another file has the same id |

**Two files with one id** happen when somebody copies a file, or when a sync client keeps both versions. The one with the
later `modified` is used; if equal, the one whose name matches the document; then the first path. The other one is
reported and stays. A program SHOULD offer to add it as a copy with a new id.

A later version of `library.exfa.json` makes the whole folder read-only for this program.

## 4. Saving

The program keeps what it last read or wrote as the **base** and compares three states: base, disk, memory.

1. Read the folder again.
2. Merge record by record (each fit, group, series, folder description, character, … on its own):

   | disk | memory | result |
   |---|---|---|
   | unchanged | changed | memory is written |
   | changed | unchanged | the disk is taken over |
   | same change | same change | nothing to do |
   | changed | changed differently | **conflict**: the disk stays, the program gets both versions |
   | changed | deleted | conflict: the fit stays |
   | deleted | changed | conflict: the fit is written again |

3. Write only files whose record changed, then remove files that are no longer needed. New content MUST be complete on
   disk before an old file is removed.
4. Just before each write or removal, check that the file still has the content read in step 1. If not, start again at 1.

- **A write replaces the file in one step**: write a temporary file named `*.exfa-tmp` in the same directory, flush it,
  rename it over the target. After a crash the file has its old or its new content.
- A file keeps its path until the name or the folder of the fit changes, so a file the user renamed keeps their name.
- `modified` MUST be updated when a document changes, including its name.
- After a conflict the program continues with the disk version as base. Saving its own version again then wins.
- **Absent is not always deleted.** A protected file counts as unchanged. So does a missing index, which is written again.
  A folder that is suddenly empty or gone (unplugged drive, cloud folder not there yet) stops the save with `FOLDER_MISSING`.
- There is no lock file. The check in step 4 leaves a gap of moments; programs that write at high rates to one library
  should go through one process.

**Export into a folder** is the same without a base: fits that are only in the folder stay, and of two versions the later
`modified` wins (`prefer: 'newer'`) or the exported one (`'mine'`).

## 5. Watching for changes

A program that shows the library SHOULD notice changes from outside, by file events or by reading again when its window
gets the focus. It then saves (§4), which takes the changes over. It MUST NOT replace a fit the user is editing without telling them.

## 6. Versions

`exfa/library-index@1`, `exfa/fit@1`, `exfa/group@1`, `exfa/series@1` and `exfa/folder@1` stay as they are; these rules are for programs and need no
conversion. Two things from format package 1.3 and older are cleaned up:

- Groups in the index: a group file wins over them, the others move to `groups/` with the first save.
- Files left behind by renaming a fit: they show up as `DUPLICATE_ID`.

Programs with format package 1.4 and older do not know `series/`, those with 1.5 and older not `_folder.json`. They ignore the files and leave them alone. When
such a program renames a folder, the description stays behind in the old directory. Variants and versions are inside the fit file, where older programs keep them.

A change that older programs would misread gets a new number (`@2`).

## 7. In code

```ts
import { openFolder, syncFolder, type FolderIO } from '@exfa/format';

let base = await openFolder(io);            // io: FolderIO, the host's file access
let library = base.library;                 // base.problems: files to tell the user about
// … edits …
const result = await syncFolder(io, base, library);
base = result.folder;                       // base of the next save
library = result.folder.library;            // includes changes made outside
// result.conflicts: { kind, id, kept, disk, mine }
```

```rust
let base = exfa_format::open_directory(path)?;
let mut library = base.library.clone();
// … edits …
let report = exfa_format::sync_directory(path, Some(&base), &library, Prefer::Disk)?;
```

`toFiles` / `fromFiles` turn a library into a set of files and back, for archives. They use the same layout.
