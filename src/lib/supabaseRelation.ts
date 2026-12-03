/** Supabase embedded relations may return an object or a one-element array depending on cardinality hints. */
export function relationOne<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? value[0] ?? null : value
}