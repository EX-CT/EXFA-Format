import type { Library } from './types.js';

type Shared = Pick<Library, 'characters' | 'damage_patterns' | 'target_profiles' | 'scenarios'>;
const byId = <T extends { id: string }>(...records: T[]): Record<string, T> => Object.fromEntries(records.map((record) => [record.id, record]));
const named = (id: string, name: string, zh: string) => ({ id, name, i18n: { zh: { name: zh } }, builtin: true });
const damage = (em: number, thermal = em, kinetic = em, explosive = em) => ({ em, thermal, kinetic, explosive });
const ship = (signature_radius: number, max_velocity: number, radius: number) => ({ signature_radius, max_velocity, radius });

/** The records whose ids mean the same everywhere (docs/levels.md §7). `rust/src/builtins.json` is the same table; a test
 *  compares them. */
export const BUILTINS: Shared = {
  characters: byId(
    { ...named('all5', 'All skills V', '全部技能 5 级'), default_level: 5, levels: {} },
    { ...named('all4', 'All skills IV', '全部技能 4 级'), default_level: 4, levels: {} },
    { ...named('all0', 'No skills', '没有技能'), default_level: 0, levels: {} },
  ),
  damage_patterns: byId(
    { ...named('uniform', 'Uniform', '平均伤害'), ...damage(25) },
    { ...named('em', 'EM', '电磁'), ...damage(100, 0, 0, 0) },
    { ...named('thermal', 'Thermal', '热能'), ...damage(0, 100, 0, 0) },
    { ...named('kinetic', 'Kinetic', '动能'), ...damage(0, 0, 100, 0) },
    { ...named('explosive', 'Explosive', '爆炸'), ...damage(0, 0, 0, 100) },
  ),
  target_profiles: byId(
    { ...named('none', 'Ideal target', '理想目标'), ...damage(0) },
    { ...named('frigate', 'Frigate', '护卫舰'), ...damage(0), ...ship(35, 400, 40) },
    { ...named('cruiser', 'Cruiser', '巡洋舰'), ...damage(0), ...ship(125, 250, 150) },
    { ...named('battleship', 'Battleship', '战列舰'), ...damage(0), ...ship(400, 100, 400) },
    { ...named('uniform-50', 'Uniform 50% resists', '各项抗性 50%'), ...damage(0.5), ...ship(125, 200, 150) },
  ),
  scenarios: byId(
    { ...named('orbit-10k', 'Frigate orbiting at 10 km', '护卫舰 10 km 环绕'), target: { profile_id: 'frigate' },
      params: { distance_m: 10000, tgt_speed_pct: 100, tgt_angle_deg: 90, atk_speed_pct: 0 } },
  ),
};

/** Adds the built-in records that are not there yet; a library folder leaves them out. Changes `library`. */
export function addBuiltins(library: Library): void {
  for (const kind of Object.keys(BUILTINS) as (keyof Shared)[]) {
    const records = library[kind] as Record<string, unknown>;
    for (const [id, record] of Object.entries(BUILTINS[kind])) if (!Object.hasOwn(records, id)) records[id] = structuredClone(record);
  }
}
