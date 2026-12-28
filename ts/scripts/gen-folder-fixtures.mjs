// Writes fixtures/folder.json: library folder cases that both implementations run (docs/library-folder.md).
// A case starts from `start` (files), is loaded, then `outside` changes the disk and `edits` change the loaded library,
// then it is saved. `files` is the folder afterwards: path -> name of the fit or group in it (null: not checked).
import { writeFile } from 'node:fs/promises';

const T = (n) => `2026-12-0${n}T00:00:00.000Z`;
const fit = (id, name, more = {}) => ({ format: 'exfa/fit@1', id, name, modified: T(1), fit: { ship: { type_id: 587 } }, ...more });
const group = (id, name) => ({ format: 'exfa/group@1', id, name, actors: [], relations: [] });
const series = (id, name, more = {}) => ({ format: 'exfa/series@1', id, name, members: [{ fit_id: 'a' }, { fit_id: 'b', from: 'a', note: 'slower' }], relations: [], ...more });
const info = (more = {}) => ({ format: 'exfa/folder@1', ...more });
const character = (id, name) => ({ id, name, default_level: 4, levels: {} });
const index = (more = {}) => ({ format: 'exfa/library-index@1', folders: [], characters: {}, damage_patterns: {}, target_profiles: {}, scenarios: {}, fleets: {}, ...more });
const I = 'library.exfa.json';
const start = { [I]: index(), 'PvP/Rifter.a.exfa.json': fit('a', 'Rifter'), 'Merlin.b.exfa.json': fit('b', 'Merlin') };
const same = { [I]: null, 'PvP/Rifter.a.exfa.json': 'Rifter', 'Merlin.b.exfa.json': 'Merlin' };
const set = (id, values) => ({ op: 'set', kind: 'fits', id, values });
const put = (kind, value) => ({ op: 'put', kind, id: value.id, value });
const del = (kind, id) => ({ op: 'delete', kind, id });

const cases = [
  { name: 'saving without changes writes nothing', start, files: same, written: [], removed: [] },
  { name: 'a new folder gets an index', start: {}, edits: [put('fits', fit('a', 'Rifter', { folder: 'PvP' })), put('groups', group('g', 'Gang'))],
    files: { [I]: null, 'PvP/Rifter.a.exfa.json': 'Rifter', 'groups/g.json': 'Gang' } },
  { name: 'an edit writes one file', start, edits: [set('a', { notes: 'x', modified: T(2) })], files: same, written: ['PvP/Rifter.a.exfa.json'], removed: [] },
  { name: 'renaming a fit leaves no old file', start, edits: [set('a', { name: 'Wolf' })],
    files: { [I]: null, 'PvP/Wolf.a.exfa.json': 'Wolf', 'Merlin.b.exfa.json': 'Merlin' }, removed: ['PvP/Rifter.a.exfa.json'] },
  { name: 'moving a fit leaves no old file', start, edits: [set('a', { folder: 'PvE/L4' })],
    files: { [I]: null, 'PvE/L4/Rifter.a.exfa.json': 'Rifter', 'Merlin.b.exfa.json': 'Merlin' } },
  { name: 'a deleted fit stays deleted', start, edits: [del('fits', 'b')], files: { [I]: null, 'PvP/Rifter.a.exfa.json': 'Rifter' }, removed: ['Merlin.b.exfa.json'] },
  { name: 'renaming only the case keeps the file', start, edits: [set('a', { name: 'RIFTER' })], files: { ...same, 'PvP/Rifter.a.exfa.json': 'RIFTER' }, removed: [] },
  { name: 'folders that differ only in case are one directory', start, edits: [put('fits', fit('c', 'Slasher', { folder: 'pvp' }))],
    files: { ...same, 'PvP/Slasher.c.exfa.json': 'Slasher' } },
  { name: 'ids that differ only in case get their own files', start: {}, edits: [put('fits', fit('x', 'Same')), put('fits', fit('X', 'Same'))],
    files: { [I]: null, 'Same.X.exfa.json': 'Same', 'Same.x~2.exfa.json': 'Same' } },
  { name: 'names that Windows refuses are made safe', start: {},
    edits: [put('fits', fit('a', 'CON')), put('fits', fit('b', '.hidden', { folder: 'aux/dots...' })), put('fits', fit('c*', 'a/b:c?'))],
    files: { [I]: null, '_CON.a.exfa.json': 'CON', '_aux/dots___/_hidden.b.exfa.json': '.hidden', 'a_b_c_.c%2A.exfa.json': 'a/b:c?' } },
  { name: 'long names are cut by bytes, not in the middle of a character', start: {},
    edits: [put('fits', fit('a', '\u8230'.repeat(60))), put('fits', fit('b', '\u{1F680}'.repeat(60))), put('fits', fit('c', 'n'.repeat(200)))],
    files: { [I]: null, [`${'\u8230'.repeat(40)}.a.exfa.json`]: null, [`${'\u{1F680}'.repeat(30)}.b.exfa.json`]: null, [`${'n'.repeat(80)}.c.exfa.json`]: null } },
  { name: 'a file renamed by the user stays where it is', start: { ...start, 'Merlin.b.exfa.json': undefined, 'my best fit.exfa.json': fit('b', 'Merlin') },
    edits: [set('b', { notes: 'x' })], files: { [I]: null, 'PvP/Rifter.a.exfa.json': 'Rifter', 'my best fit.exfa.json': 'Merlin' }, removed: [] },
  { name: 'a file moved by the user moves the fit', start, outside: { remove: ['Merlin.b.exfa.json'], write: { 'New/Merlin.b.exfa.json': fit('b', 'Merlin') } },
    files: { [I]: null, 'PvP/Rifter.a.exfa.json': 'Rifter', 'New/Merlin.b.exfa.json': 'Merlin' }, folders: { b: 'New' }, written: [], removed: [] },

  { name: 'a fit edited outside is taken over', start, outside: { write: { 'Merlin.b.exfa.json': fit('b', 'Merlin', { notes: 'outside', modified: T(2) }) } },
    edits: [set('a', { notes: 'mine' })], files: same, notes: { a: 'mine', b: 'outside' }, written: ['PvP/Rifter.a.exfa.json'] },
  { name: 'a fit added outside is taken over', start, outside: { write: { 'Punisher.c.exfa.json': fit('c', 'Punisher') } }, files: { ...same, 'Punisher.c.exfa.json': 'Punisher' }, written: [] },
  { name: 'a fit deleted outside is deleted', start, outside: { remove: ['Merlin.b.exfa.json'] }, files: { [I]: null, 'PvP/Rifter.a.exfa.json': 'Rifter' }, written: [] },
  { name: 'both edited: the disk is not overwritten', start, outside: { write: { 'PvP/Rifter.a.exfa.json': fit('a', 'Rifter', { notes: 'outside', modified: T(2) }) } },
    edits: [set('a', { notes: 'mine', modified: T(3) })], files: same, notes: { a: 'outside' }, conflicts: [['fits', 'a', 'disk']], written: [] },
  { name: 'both edited: prefer the newer one', start, prefer: 'newer', outside: { write: { 'PvP/Rifter.a.exfa.json': fit('a', 'Rifter', { notes: 'outside', modified: T(2) }) } },
    edits: [set('a', { notes: 'mine', modified: T(3) })], files: same, notes: { a: 'mine' }, conflicts: [['fits', 'a', 'mine']] },
  { name: 'both made the same edit: no conflict', start, outside: { write: { 'PvP/Rifter.a.exfa.json': fit('a', 'Rifter', { notes: 'x' }) } },
    edits: [set('a', { notes: 'x' })], files: same, conflicts: [], written: [] },
  { name: 'edited outside, deleted here: the edit survives', start, outside: { write: { 'Merlin.b.exfa.json': fit('b', 'Merlin', { notes: 'outside' }) } },
    edits: [del('fits', 'b')], files: same, notes: { b: 'outside' }, conflicts: [['fits', 'b', 'disk']] },
  { name: 'deleted outside, edited here: the edit survives', start, outside: { remove: ['Merlin.b.exfa.json'] },
    edits: [set('b', { notes: 'mine' })], files: same, notes: { b: 'mine' }, conflicts: [['fits', 'b', 'mine']] },
  { name: 'different characters edited on both sides are merged', start: { ...start, [I]: index({ characters: { p: character('p', 'Pilot'), q: character('q', 'Other') } }) },
    outside: { write: { [I]: index({ characters: { p: character('p', 'Pilot outside'), q: character('q', 'Other') } }) } },
    edits: [put('characters', character('q', 'Other mine'))], files: same, characters: { p: 'Pilot outside', q: 'Other mine' }, conflicts: [], written: [I] },
  { name: 'built-in characters are not stored', start, edits: [put('characters', { ...character('all5', 'All 5'), builtin: true })], files: same, characters: {}, written: [] },
  { name: 'unknown index fields survive', start: { ...start, [I]: index({ future: { a: 1 } }) }, edits: [put('characters', character('p', 'Pilot'))], files: same, extra: { future: { a: 1 } } },

  { name: 'a damaged file is reported and left alone', start: { ...start, 'Broken.x.exfa.json': '{ "format": ' }, edits: [set('a', { notes: 'x' })],
    files: { ...same, 'Broken.x.exfa.json': null }, problems: [['Broken.x.exfa.json', 'INVALID_FIT_DOCUMENT']], raw: { 'Broken.x.exfa.json': '{ "format": ' } },
  { name: 'a fit whose file gets damaged is not lost', start, outside: { write: { 'Merlin.b.exfa.json': '<<<<<<< HEAD' } }, files: { ...same, 'Merlin.b.exfa.json': null },
    notes: { b: null }, problems: [['Merlin.b.exfa.json', 'INVALID_FIT_DOCUMENT']], written: [], raw: { 'Merlin.b.exfa.json': '<<<<<<< HEAD' } },
  { name: 'editing a fit whose file is damaged writes a new file', start, outside: { write: { 'Merlin.b.exfa.json': '<<<<<<< HEAD' } }, edits: [set('b', { notes: 'x' })],
    files: { ...same, 'Merlin.b.exfa.json': null, 'Merlin.b~2.exfa.json': 'Merlin' }, notes: { b: 'x' }, problems: [['Merlin.b.exfa.json', 'INVALID_FIT_DOCUMENT']] },
  { name: 'a damaged index is not overwritten', start: { ...start, [I]: index({ characters: { p: character('p', 'Pilot') } }) }, outside: { write: { [I]: '{' } },
    edits: [set('a', { notes: 'x' })], files: same, characters: { p: 'Pilot' }, problems: [[I, 'INVALID_LIBRARY_INDEX']], written: ['PvP/Rifter.a.exfa.json'], raw: { [I]: '{' } },
  { name: 'a removed index is written again', start: { ...start, [I]: index({ characters: { p: character('p', 'Pilot') } }) }, outside: { remove: [I] },
    files: same, characters: { p: 'Pilot' }, written: [I] },
  { name: 'an empty folder is not a deleted library', start, outside: { remove: Object.keys(start) }, error: 'FOLDER_MISSING' },
  { name: 'an index of a later version stops the save', start: { ...start, [I]: { ...index(), format: 'exfa/library-index@2' } }, edits: [set('a', { notes: 'x' })], error: 'UNSUPPORTED_VERSION' },
  { name: 'a fit of a later version is left alone', start: { ...start, 'Next.n.exfa.json': fit('n', 'Next', { format: 'exfa/fit@2' }) }, files: { ...same, 'Next.n.exfa.json': null },
    problems: [['Next.n.exfa.json', 'UNSUPPORTED_VERSION']], written: [] },
  { name: 'a package in the folder is not a fit', start: { ...start, 'Shared.exfa.json': { format: 'exfa/package@1', library: {} } }, files: { ...same, 'Shared.exfa.json': null },
    problems: [['Shared.exfa.json', 'NOT_A_FIT']], written: [] },
  { name: 'of two files with one id the newer is used and both stay', start: { ...start, 'Merlin (copy).exfa.json': fit('b', 'Merlin', { notes: 'copy', modified: T(2) }) },
    files: { ...same, 'Merlin (copy).exfa.json': 'Merlin' }, notes: { b: 'copy' }, problems: [['Merlin.b.exfa.json', 'DUPLICATE_ID']], written: [], removed: [] },
  { name: 'a byte order mark and Windows line ends are fine', start: { ...start, 'Merlin.b.exfa.json': `\ufeff${JSON.stringify(fit('b', 'Merlin'), null, 2).replaceAll('\n', '\r\n')}` },
    edits: [set('b', { notes: 'x' })], files: same, notes: { b: 'x' }, written: ['Merlin.b.exfa.json'] },
  { name: 'hidden directories are ignored', start: { ...start, '.stversions/Merlin.b.exfa.json': fit('b', 'Old', { modified: T(9) }) }, files: { ...same, '.stversions/Merlin.b.exfa.json': null }, written: [] },

  { name: 'groups repeated in an old index move to their files', start: { ...start, [I]: index({ groups: { g: group('g', 'Gang') } }) }, files: { ...same, 'groups/g.json': 'Gang' }, written: ['groups/g.json', I] },
  { name: 'the file of a group wins over an old index', start: { ...start, [I]: index({ groups: { g: group('g', 'Old') } }), 'groups/g.json': group('g', 'New') }, files: { ...same, 'groups/g.json': 'New' }, written: [I] },
  { name: 'a deleted group stays deleted', start: { ...start, 'groups/g.json': group('g', 'Gang') }, edits: [del('groups', 'g')], files: same, removed: ['groups/g.json'] },
  { name: 'fits may be in a folder called groups', start, edits: [set('a', { folder: 'groups' }), put('groups', group('a', 'Gang'))],
    files: { [I]: null, 'groups/Rifter.a.exfa.json': 'Rifter', 'groups/a.json': 'Gang', 'Merlin.b.exfa.json': 'Merlin' }, folders: { a: 'groups' } },

  { name: 'a series has a file of its own', start, edits: [put('series', series('s', 'Kiting'))], files: { ...same, 'series/s.json': 'Kiting' }, written: ['series/s.json'], removed: [] },
  { name: 'a deleted series stays deleted, its fits stay', start: { ...start, 'series/s.json': series('s', 'Kiting') }, edits: [del('series', 's')], files: same, written: [], removed: ['series/s.json'] },
  { name: 'both edited a series: the disk is not overwritten', start: { ...start, 'series/s.json': series('s', 'Kiting') },
    outside: { write: { 'series/s.json': series('s', 'Outside') } }, edits: [put('series', series('s', 'Mine'))],
    files: { ...same, 'series/s.json': 'Outside' }, conflicts: [['series', 's', 'disk']], written: [] },
  { name: 'relations and unknown fields of a series are kept', start: { ...start, 'series/s.json': series('s', 'Kiting', { color: 'red', relations: [{ id: 'r', kind: 'annoys', target: { kind: 'series', id: 'gone' }, x: 1 }] }) },
    edits: [set('a', { notes: 'x' })], files: { ...same, 'series/s.json': 'Kiting' }, written: ['PvP/Rifter.a.exfa.json'] },
  { name: 'damaged and later series are reported and left alone', start: { ...start, 'series/s.json': '{', 'series/t.json': { ...series('t', 'Next'), format: 'exfa/series@2' }, 'series/u.json': { ...series('', 'None') }, 'series/notes.json': {} },
    files: { ...same, 'series/s.json': null, 'series/t.json': null, 'series/u.json': null, 'series/notes.json': null },
    problems: [['series/s.json', 'INVALID_SERIES'], ['series/t.json', 'UNSUPPORTED_VERSION'], ['series/u.json', 'MISSING_SERIES_ID']], written: [], raw: { 'series/s.json': '{' } },
  { name: 'a series whose file gets damaged is not lost', start: { ...start, 'series/s.json': series('s', 'Kiting') }, outside: { write: { 'series/s.json': '<<<<<<< HEAD' } },
    edits: [put('series', series('s', 'Mine'))], files: { ...same, 'series/s.json': null, 'series/s~2.json': 'Mine' }, problems: [['series/s.json', 'INVALID_SERIES']] },

  { name: 'a description is a file in its directory', start, edits: [put('folder_info', { id: 'PvP', ...info() }), put('folder_info', { id: 'New/Set', ...info({ name: 'Set' }) })],
    files: { ...same, 'PvP/_folder.json': null, 'New/Set/_folder.json': 'Set' }, written: ['New/Set/_folder.json', 'PvP/_folder.json'], removed: [] },
  { name: 'a description is read, changed and removed', start: { ...start, 'PvP/_folder.json': info({ name: 'PvP' }), 'Gone/_folder.json': info(), '_folder.json': info({ name: 'My library', x: 1 }) },
    edits: [{ op: 'set', kind: 'folder_info', id: 'PvP', values: { name: 'PVP' } }, del('folder_info', 'Gone')],
    files: { ...same, 'PvP/_folder.json': 'PVP', '_folder.json': 'My library' }, written: ['PvP/_folder.json'], removed: ['Gone/_folder.json'] },
  { name: 'two spellings of a folder have one description', start: { ...start, 'PvP/_folder.json': info({ name: 'PvP' }) }, edits: [put('folder_info', { id: 'pvp', ...info({ name: 'other' }) })],
    files: { ...same, 'PvP/_folder.json': 'PvP' }, written: [], removed: [] },
  { name: 'only the spelling of a described folder changes', start: { ...start, 'PvP/_folder.json': info({ name: 'PvP' }) }, edits: [del('folder_info', 'PvP'), put('folder_info', { id: 'pvp', ...info({ name: 'PVP' }) })],
    files: { ...same, 'PvP/_folder.json': 'PVP' }, removed: [] },
  { name: 'a directory renamed by the user takes its description along', start: { ...start, 'PvP/_folder.json': info({ notes: 'n' }) },
    outside: { remove: ['PvP/_folder.json', 'PvP/Rifter.a.exfa.json'], write: { 'Fights/_folder.json': info({ notes: 'n' }), 'Fights/Rifter.a.exfa.json': fit('a', 'Rifter') } },
    files: { [I]: null, 'Merlin.b.exfa.json': 'Merlin', 'Fights/Rifter.a.exfa.json': 'Rifter', 'Fights/_folder.json': null }, folders: { a: 'Fights' }, written: [], removed: [] },
  { name: 'both edited a description: the disk is not overwritten', start: { ...start, 'PvP/_folder.json': info() }, outside: { write: { 'PvP/_folder.json': info({ name: 'Outside' }) } },
    edits: [{ op: 'set', kind: 'folder_info', id: 'PvP', values: { name: 'Mine' } }], files: { ...same, 'PvP/_folder.json': 'Outside' }, conflicts: [['folder_info', 'PvP', 'disk']], written: [] },
  { name: 'damaged and later descriptions are reported and left alone', start: { ...start, 'PvP/_folder.json': '{', 'A/_folder.json': info({ format: 'exfa/folder@2' }), 'B/_folder.json': {}, 'groups/_folder.json': info({ name: 'Groups' }) },
    edits: [put('folder_info', { id: 'PvP', ...info({ name: 'Mine' }) })], files: { ...same, 'PvP/_folder.json': null, 'A/_folder.json': null, 'B/_folder.json': null, 'groups/_folder.json': 'Groups' },
    problems: [['A/_folder.json', 'UNSUPPORTED_VERSION'], ['PvP/_folder.json', 'INVALID_FOLDER']], written: [], raw: { 'PvP/_folder.json': '{' } },
  { name: 'a description whose file gets damaged is not lost', start: { ...start, 'PvP/_folder.json': info({ name: 'PvP' }) }, outside: { write: { 'PvP/_folder.json': '<<<<<<< HEAD' } },
    files: { ...same, 'PvP/_folder.json': null }, problems: [['PvP/_folder.json', 'INVALID_FOLDER']], written: [], removed: [], raw: { 'PvP/_folder.json': '<<<<<<< HEAD' } },
  { name: 'variants, versions and relations stay in the file of the fit', start: { ...start, 'Merlin.b.exfa.json': fit('b', 'Merlin', { variants: [{ id: 'v', name: 'V', x: 1, fit: { ship: { type_id: 587 } }, versions: [{ id: '1', name: 'V1', at: T(1) }] }], relations: [{ id: 'r', kind: 'annoys', target: { kind: 'fit', id: 'gone' } }] }) },
    edits: [set('b', { notes: 'x' })], files: same, notes: { b: 'x' }, written: ['Merlin.b.exfa.json'] },
];
await writeFile(new URL('../../fixtures/folder.json', import.meta.url), `${JSON.stringify(cases, null, 1)}\n`);
console.log(`${cases.length} cases`);
