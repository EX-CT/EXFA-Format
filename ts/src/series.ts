import type { Library, Series } from './types.js';

const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** A fresh empty series document (`exfa/series@1`). */
export function newSeries(name = 'New series', id?: string): Series {
  return { format: 'exfa/series@1', id: id ?? uid(), name, members: [], relations: [] };
}

/** The series a fit belongs to. */
export function seriesOf(library: Library, fitId: string): Series[] {
  return Object.values(library.series ?? {}).filter((series) => series.members.some((member) => member.fit_id === fitId));
}
