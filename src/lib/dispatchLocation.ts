/** Cities and municipalities of Cavite. The database holds the same list (dispatch_locations); this is the fallback. */
export const CAVITE_LOCATIONS = [
  'Alfonso',
  'Amadeo',
  'Bacoor',
  'Carmona',
  'Cavite City',
  'Dasmariñas',
  'General Emilio Aguinaldo',
  'General Mariano Alvarez',
  'General Trias',
  'Imus',
  'Indang',
  'Kawit',
  'Magallanes',
  'Maragondon',
  'Mendez',
  'Naic',
  'Noveleta',
  'Rosario',
  'Silang',
  'Tagaytay',
  'Tanza',
  'Ternate',
  'Trece Martires',
] as const

export type DispatchPlaceFields = {
  origin?: string | null
  destination?: string | null
  routes?: { name: string } | null
}

/** "Imus → Tagaytay", a single place, or the saved route name, whichever the dispatch has */
export function formatDispatchRoute(d: DispatchPlaceFields): string {
  const o = d.origin?.trim()
  const t = d.destination?.trim()
  if (o && t) return `${o} → ${t}`
  if (o) return `From ${o}`
  if (t) return `To ${t}`
  return d.routes?.name ?? '—'
}

/** Merge database locations with the built-in Cavite list, no duplicates, sorted */
export function mergeLocations(fromDb: string[]): string[] {
  const seen = new Map<string, string>()
  for (const name of [...CAVITE_LOCATIONS, ...fromDb]) {
    const clean = name.trim()
    if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}
