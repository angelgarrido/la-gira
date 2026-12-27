// How much the pipeline may do, kept casual on purpose (owner's decision, 2026-12-27).
// See docs/design/question-bank.md → "When it runs".
import { EntityKind } from './model.js'
import { needsMore } from './rules.js'

/** Entities processed per day, all triggers together */
export const DAILY_ENTITY_CAP = 100

/** Entities one game may queue */
export const PER_GAME: Record<EntityKind, number> = {
	[EntityKind.Song]: 5,
	[EntityKind.Record]: 2,
	[EntityKind.Artist]: 2,
}

/** Pages read per entity and run */
export const MAX_PAGES_PER_RUN = 10

export interface QueueCandidate {
	id: string
	kind: EntityKind
	/** Active questions it has now */
	active: number
	exhaustedUntil?: number
	/** Already queued or being processed */
	running?: boolean
}

/** The entities a game queues: below target, not waiting, not running; the fewest questions first */
export function pickForGame(candidates: QueueCandidate[], now: number): string[] {
	const seen = new Set<string>()
	const eligible = candidates.filter((candidate) => {
		if (seen.has(candidate.id)) return false
		seen.add(candidate.id)
		return needsMore(candidate.kind, candidate.active) && !candidate.running && !((candidate.exhaustedUntil ?? 0) > now)
	})
	return [EntityKind.Song, EntityKind.Record, EntityKind.Artist].flatMap((kind) =>
		eligible
			.filter((candidate) => candidate.kind === kind)
			.sort((a, b) => a.active - b.active)
			.slice(0, PER_GAME[kind])
			.map((candidate) => candidate.id),
	)
}

/** How many of `wanted` still fit in today's cap */
export const withinCap = (usedToday: number, wanted: number) => Math.max(0, Math.min(wanted, DAILY_ENTITY_CAP - usedToday))
