import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compileGroup,
  newGroup,
  resolve,
  summarizeGroup,
  type CompiledGroup,
  type Fit,
  type FitDocument,
  type FitRequest,
  type Group,
  type GroupBatchResponse,
  type GroupSummary,
  type Library,
} from '../src';
import { fixturePath, loadEngineValidators, loadFormatSchemas } from '../scripts/engine-schema.mjs';

const makeDoc = (id: string, name: string, fit?: Partial<Fit>): FitDocument => ({
  format: 'exfa/fit@1',
  id,
  name,
  fit: {
    ship: { type_id: 587, mode_type_id: null },
    modules: [],
    drones: [],
    fighters: [],
    implants: [],
    boosters: [],
    cargo: [],
    projected: [],
    fleet_buffs: [],
    environment: { effect_type_ids: [], system_security: null },
    options: { factor_reload: false, spool: 1, rah: 'adapt' },
    ...fit,
  },
  refs: { character_id: 'all5', damage_pattern_id: 'uniform', target_profile_id: 'none', scenario_ids: [] },
  links: { booster_fit_ids: [], projected_fits: [] },
  alternatives: [],
  branches: [],
  history: [],
});

const makeLibrary = (): Library => ({
  format: 'exfa/library@1',
  folders: [],
  fits: {
    'logi-fit': makeDoc('logi-fit', 'Logistics', {
      modules: [
        { id: 'rep-1', type_id: 11355, slot: 'high', state: 'active' },
        { id: 'rep-2', type_id: 11355, slot: 'high', state: 'active' },
      ],
      drones: [{ id: 'drone-1', type_id: 2488, quantity: 2, active: 2 }],
      fighters: [{ id: 'ftr-1', type_id: 2305, quantity: 1, active: true }],
      cargo: [{ id: 'cargo-1', type_id: 21898, quantity: 5 }],
    }),
    'dps-a': makeDoc('dps-a', 'DPS A', { ship: { type_id: 624, mode_type_id: null } }),
    'dps-b': makeDoc('dps-b', 'DPS B', { ship: { type_id: 11174, mode_type_id: null } }),
  },
  characters: { all5: { id: 'all5', name: 'All 5', default_level: 5, levels: {} } },
  damage_patterns: {},
  target_profiles: {},
  scenarios: {},
  fleets: {},
  groups: {},
});

const fitsOf = (request: { fits: { id: string; label: string; fit: FitRequest }[] }) => request.fits;

describe('newGroup', () => {
  it('creates an empty exfa/group@1 document with a generated id', () => {
    const group = newGroup();
    expect(group.format).toBe('exfa/group@1');
    expect(group.id).toBeTruthy();
    expect(group.actors).toEqual([]);
    expect(group.relations).toEqual([]);
    expect(newGroup('Named', 'fixed-id')).toMatchObject({ id: 'fixed-id', name: 'Named' });
  });
});

describe('compileGroup', () => {
  it('emits one batch.fits entry per actor in order, with id and label', async () => {
    const library = makeLibrary();
    const group: Group = {
      ...newGroup('Fleet', 'g1'),
      actors: [
        { id: 'logi', fit_id: 'logi-fit', label: 'Logi' },
        { id: 'dps', fit_id: 'dps-a' },
      ],
    };
    const { request, issues } = compileGroup(library, group);
    expect(issues).toEqual([]);
    expect(request.batch_version).toBe(1);
    const fits = fitsOf(request);
    expect(fits.map((entry) => entry.id)).toEqual(['logi', 'dps']);
    expect(fits[0].label).toBe('Logi');
    expect(fits[1].label).toBe('DPS A');
    expect(fits[0].fit.modules.map((module) => module.id)).toEqual(['rep-1', 'rep-2']);

    const { validateAppCompatible } = await loadEngineValidators();
    for (const entry of fits) {
      expect(validateAppCompatible(entry.fit), JSON.stringify(validateAppCompatible.errors)).toBe(true);
    }
  });

  it('projects the full source fit with a classified select whitelist', () => {
    const library = makeLibrary();
    const group: Group = {
      ...newGroup('Fleet', 'g1'),
      actors: [
        { id: 'logi', fit_id: 'logi-fit' },
        { id: 'dps', fit_id: 'dps-a' },
      ],
      relations: [{
        id: 'rel-1', kind: 'project', source: 'logi', targets: ['dps'],
        source_item_ids: ['rep-1', 'drone-1', 'ftr-1'], amount: 2, distance_m: 8000,
      }],
    };
    const { request, issues } = compileGroup(library, group);
    expect(issues).toEqual([]);
    const dps = fitsOf(request).find((entry) => entry.id === 'dps')!.fit;
    expect(dps.projected).toHaveLength(1);
    const projected = dps.projected[0] as Extract<NonNullable<typeof dps.projected[0]>, { kind: 'fit' }>;
    expect(projected.kind).toBe('fit');
    expect(projected.amount).toBe(2);
    expect(projected.distance_m).toBe(8000);
    expect(projected.select).toEqual({ module_ids: ['rep-1'], drone_ids: ['drone-1'], fighter_ids: ['ftr-1'] });
    expect(projected.fit.modules.map((module) => module.id)).toEqual(['rep-1', 'rep-2']);
  });

  it('omits select entirely when the relation has no source_item_ids', () => {
    const library = makeLibrary();
    const group: Group = {
      ...newGroup('Fleet', 'g1'),
      actors: [{ id: 'logi', fit_id: 'logi-fit' }, { id: 'dps', fit_id: 'dps-a' }],
      relations: [{ id: 'rel-1', kind: 'project', source: 'logi', targets: ['dps'] }],
    };
    const { request, issues } = compileGroup(library, group);
    expect(issues).toEqual([]);
    const dps = fitsOf(request).find((entry) => entry.id === 'dps')!.fit;
    const projected = dps.projected[0] as Record<string, unknown>;
    expect(projected.kind).toBe('fit');
    expect(projected.amount).toBe(1);
    expect(projected.distance_m).toBeNull();
    expect('select' in projected).toBe(false);
  });

  it('pushes command relations onto fleet.booster_fits', () => {
    const library = makeLibrary();
    const group: Group = {
      ...newGroup('Fleet', 'g1'),
      actors: [{ id: 'boost', fit_id: 'logi-fit' }, { id: 'dps', fit_id: 'dps-a' }],
      relations: [{ id: 'rel-1', kind: 'command', source: 'boost', targets: ['dps'] }],
    };
    const { request, issues } = compileGroup(library, group);
    expect(issues).toEqual([]);
    const dps = fitsOf(request).find((entry) => entry.id === 'dps')!.fit;
    expect(dps.fleet.booster_fits).toHaveLength(1);
    expect(dps.fleet.booster_fits[0].modules.map((module) => module.id)).toEqual(['rep-1', 'rep-2']);
    expect(dps.projected).toHaveLength(0);
  });

  it('skips disabled relations and reports missing actors, targets, and item ids', () => {
    const library = makeLibrary();
    const group: Group = {
      ...newGroup('Fleet', 'g1'),
      actors: [{ id: 'logi', fit_id: 'logi-fit' }, { id: 'dps', fit_id: 'dps-a' }, { id: 'ghost', fit_id: 'missing-fit' }],
      relations: [
        { id: 'rel-off', kind: 'project', source: 'logi', targets: ['dps'], enabled: false },
        { id: 'rel-baditem', kind: 'project', source: 'logi', targets: ['dps'], source_item_ids: ['rep-1', 'nope'] },
        { id: 'rel-badtarget', kind: 'project', source: 'logi', targets: ['ghost', 'nobody'] },
        { id: 'rel-badsource', kind: 'command', source: 'ghost', targets: ['dps'] },
      ],
    };
    const { request, issues } = compileGroup(library, group);
    const dps = fitsOf(request).find((entry) => entry.id === 'dps')!.fit;
    // rel-off skipped; rel-baditem still projects (with issue); bad target/source produce issues only.
    expect(dps.projected).toHaveLength(1);
    expect((dps.projected[0] as { select?: { module_ids?: string[] } }).select?.module_ids).toEqual(['rep-1']);
    expect(issues.some((issue) => issue.includes('missing-fit'))).toBe(true);
    expect(issues.some((issue) => issue.includes('nope'))).toBe(true);
    expect(issues.some((issue) => issue.includes("'ghost'"))).toBe(true);
    expect(issues.some((issue) => issue.includes("'nobody'"))).toBe(true);
    expect(issues.some((issue) => issue.includes('rel-badsource'))).toBe(true);
    // the ghost actor is skipped from batch.fits
    expect(fitsOf(request).map((entry) => entry.id)).toEqual(['logi', 'dps']);
  });

  it('deep-clones the projected source fit per target', () => {
    const library = makeLibrary();
    const group: Group = {
      ...newGroup('Fleet', 'g1'),
      actors: [{ id: 'logi', fit_id: 'logi-fit' }, { id: 'a', fit_id: 'dps-a' }, { id: 'b', fit_id: 'dps-b' }],
      relations: [{ id: 'rel-1', kind: 'project', source: 'logi', targets: ['a', 'b'] }],
    };
    const { request } = compileGroup(library, group);
    const fits = fitsOf(request);
    const fitA = (fits.find((entry) => entry.id === 'a')!.fit.projected[0] as { fit: FitRequest }).fit;
    const fitB = (fits.find((entry) => entry.id === 'b')!.fit.projected[0] as { fit: FitRequest }).fit;
    expect(fitA).not.toBe(fitB);
    expect(fitA).toEqual(fitB);
    (fitA.modules[0] as { type_id: number }).type_id = 999999;
    expect(fitB.modules[0].type_id).toBe(11355);
    const source = fits.find((entry) => entry.id === 'logi')!.fit;
    expect(source.modules[0].type_id).toBe(11355);
  });
});

describe('group relations', () => {
  const library = makeLibrary();
  const group = (relations: Group['relations'], actors: Group['actors'] = [
    { id: 'dps', fit_id: 'dps-a', count: 4 }, { id: 'logi', fit_id: 'logi-fit' }, { id: 'boost', fit_id: 'dps-b' },
    { id: 'enemy', fit_id: 'dps-b', side: 'hostile' },
  ]): Group => ({ ...newGroup('Fleet', 'g1'), actors, relations });
  const codes = (compiled: CompiledGroup) => compiled.diagnostics.map((entry) => entry.code);

  it('gives the same request for every order of the relations', () => {
    const relations: Group['relations'] = [
      { id: 'a', kind: 'attack', source: 'dps', targets: ['enemy'] },
      { id: 'p', kind: 'project', source: 'logi', targets: ['dps'] },
      { id: 'c', kind: 'command', source: 'boost', targets: ['dps', 'logi'] },
    ];
    const base = compileGroup(library, group(relations));
    for (const order of [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      expect(compileGroup(library, group(order.map((index) => relations[index]))).request).toEqual(base.request);
    }
    const dps = fitsOf(base.request)[0].fit;
    expect((dps.projected[0] as { fit: FitRequest }).fit.fleet.booster_fits).toHaveLength(1); // the logi is boosted too
  });

  it('grows with the number of relations, not exponentially, when ships project on each other', () => {
    const size = (count: number) => {
      const ids = Array.from({ length: count }, (_, index) => `s${index}`);
      return JSON.stringify(compileGroup(library, group(
        ids.map((id) => ({ id, kind: 'project', source: id, targets: ids.filter((other) => other !== id) })),
        ids.map((id) => ({ id, fit_id: 'logi-fit' })),
      )).request).length;
    };
    expect(size(12) / size(6)).toBeLessThan(5); // 132 edges against 30
  });

  it('attacks the target with everything that is on it', () => {
    const compiled = compileGroup(library, group([
      { id: 'a', kind: 'attack', source: 'dps', targets: ['enemy'], distance_m: 9000 },
      { id: 'p', kind: 'project', source: 'logi', targets: ['enemy'] },
    ]));
    expect(compiled.issues).toEqual([]);
    const [scenario] = fitsOf(compiled.request)[0].fit.scenarios!;
    expect(scenario).toMatchObject({ id: 'attack:a:enemy', params: { distance_m: 9000 }, settings: { apply_projected: false } });
    expect((scenario.target.fit as FitRequest).projected).toHaveLength(1);
    expect(compiled.attacks).toEqual([{ scenario_id: 'attack:a:enemy', relation_id: 'a', source: 'dps', target: 'enemy', amount: 4 }]);
  });

  it('reports items and attackers assigned to more ships than there are', () => {
    const twice = (extra: object) => compileGroup(library, group([
      { id: 'p', kind: 'project', source: 'logi', targets: ['dps', 'boost'], source_item_ids: ['rep-1'], ...extra },
    ]));
    expect(codes(twice({}))).toEqual(['ITEM_OVER_ASSIGNED']);
    expect(twice({}).diagnostics[0].item_ids).toEqual(['rep-1']);
    expect(codes(twice({ area: true }))).toEqual([]);
    expect(codes(compileGroup(library, group([
      { id: '1', kind: 'project', source: 'logi', targets: ['dps'], source_item_ids: ['rep-1'] },
      { id: '2', kind: 'project', source: 'logi', targets: ['boost'], source_item_ids: ['rep-2'] },
    ])))).toEqual([]);
    expect(codes(compileGroup(library, group([
      { id: '1', kind: 'attack', source: 'dps', targets: ['enemy'], amount: 3 },
      { id: '2', kind: 'attack', source: 'dps', targets: ['enemy'], amount: 2 },
    ])))).toEqual(['ATTACK_OVER_ASSIGNED']);
  });

  it('uses only the relations of the group to connect ships', () => {
    const linked = makeLibrary();
    linked.fits['dps-a'].links = { booster_fit_ids: ['dps-b'], projected_fits: [{ fit_id: 'logi-fit', amount: 1, distance_m: null }] };
    linked.fleets.f = { id: 'f', name: 'F', members: [{ fit_id: 'logi-fit', role: 'member' }, { fit_id: 'dps-b', role: 'command' }] };
    const compiled = compileGroup(linked, group([]));
    expect(compiled.diagnostics.map((entry) => [entry.code, entry.actor_id])).toEqual([['LINKS_IGNORED', 'dps'], ['LINKS_IGNORED', 'logi']]);
    expect(compiled.issues).toEqual([]);
    for (const { fit } of fitsOf(compiled.request)) expect([fit.projected, fit.fleet.booster_fits]).toEqual([[], []]);
  });

  it('keeps projected effects on a fit used as a scenario target', () => {
    const own = makeLibrary();
    own.fits['dps-b'].links.projected_fits = [{ fit_id: 'logi-fit', amount: 2, distance_m: 5000 }];
    own.fits['dps-b'].refs.scenario_ids = ['s'];
    own.fits['dps-a'].refs.scenario_ids = ['s'];
    own.scenarios.s = { id: 's', name: 'S', target: { fit_id: 'dps-b' }, params: {} };
    const target = resolve(own, 'dps-a').scenarios![0].target.fit as FitRequest;
    expect(target.projected).toHaveLength(1);
    expect(target.scenarios).toBeUndefined();
  });
});

describe('shared group fixtures', () => {
  const fixture = JSON.parse(readFileSync(fixturePath('fixtures/groups.json'), 'utf8')) as {
    library: Partial<Library>;
    cases: { name: string; group: Group; expected: CompiledGroup; response?: GroupBatchResponse; summary?: GroupSummary }[];
  };
  const library = { ...makeLibrary(), ...fixture.library };
  for (const entry of fixture.cases) {
    it(entry.name, async () => {
      const compiled = compileGroup(library, entry.group);
      expect(compiled).toEqual(entry.expected);
      if (entry.response) expect(summarizeGroup(compiled, entry.response)).toEqual(entry.summary);
      const { validateAppCompatible } = await loadEngineValidators();
      for (const { fit } of compiled.request.fits) expect(validateAppCompatible(fit), JSON.stringify(validateAppCompatible.errors)).toBe(true);
      const { validateGroup } = await loadFormatSchemas();
      expect(validateGroup!(entry.group)).toBe(!entry.name.startsWith('broken'));
    });
  }
});
