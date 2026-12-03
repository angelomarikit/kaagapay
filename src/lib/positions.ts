export const POSITION_BODIES = [
  { code: 'board', label: 'Board of Directors' },
  { code: 'audit', label: 'Audit Committee' },
  { code: 'election', label: 'Election Committee' },
  { code: 'ethics', label: 'Ethics Committee' },
  { code: 'mediation', label: 'Mediation and Conciliation Committee' },
  { code: 'credit', label: 'Credit Committee' },
  { code: 'education', label: 'Education and Training Committee' },
  { code: 'gad', label: 'Gender and Development Committee' },
  { code: 'management', label: 'Management and staff' },
] as const

export type PositionBody = (typeof POSITION_BODIES)[number]['code']

export type CoopPosition = {
  code: string
  name: string
  body: PositionBody
  is_elected: boolean
  max_holders: number | null
  description: string | null
  sort_order: number
  is_active: boolean
}

export type PositionHolding = {
  id: string
  member_id: string
  position_code: string
  term_start: string
  term_end: string | null
  ended_on: string | null
}

/** A term is current until someone ends it, or until its planned end date passes. */
export function isCurrentTerm(h: Pick<PositionHolding, 'ended_on' | 'term_end'>, today: string): boolean {
  if (h.ended_on) return false
  return !h.term_end || h.term_end >= today
}

export function bodyLabel(code: string): string {
  return POSITION_BODIES.find((b) => b.code === code)?.label ?? code
}

/** Count open seats for a position (null max means any number may serve). */
export function seatsLeft(position: Pick<CoopPosition, 'max_holders'>, currentHolders: number): number | null {
  return position.max_holders === null ? null : Math.max(position.max_holders - currentHolders, 0)
}
