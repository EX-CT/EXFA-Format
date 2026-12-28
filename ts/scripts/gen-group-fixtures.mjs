// Regenerates fixtures/groups.json: group documents, the batch request they compile to, and the summary of a canned
// engine response. The TypeScript and Rust implementations are both tested against this file. Run `npm run build` first,
// then review the diff: expected values come from the TypeScript implementation.
import { readFileSync, writeFileSync } from 'node:fs';
import { compileGroup, summarizeGroup } from '../dist/index.js';

const file = new URL('../../fixtures/groups.json', import.meta.url);
const fixture = JSON.parse(readFileSync(file, 'utf8'));
const library = { format: 'exfa/library@1', folders: [], damage_patterns: {}, target_profiles: {}, scenarios: {}, fleets: {}, groups: {}, ...fixture.library };
for (const entry of fixture.cases) {
  const { request, actors, attacks, diagnostics, issues } = compileGroup(library, entry.group);
  entry.expected = { request, actors, attacks, diagnostics, issues };
  if (entry.response) entry.summary = summarizeGroup(entry.expected, entry.response);
}
const text = JSON.stringify(fixture, null, 1);
writeFileSync(file, text + '\n');
console.log(`${fixture.cases.length} cases`);
