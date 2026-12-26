// Board generation for La Gira. A new board every game, but always fair: the same mix of
// squares, no two setbacks in a row, none right after the start, and a riskier stretch near
// the goal. Pure: all randomness comes in through `random`.
import type { BoardLength, Square, SquareKind } from './types'

export const BOARD_SIZES: Record<BoardLength, number> = { short: 20, medium: 30, long: 40 }
/** A setback never sends anyone back more than this (rule: punishments stay short) */
export const MAX_SETBACK = 3
const SAFE_START = 3
const HOT_ZONE = 5
const SHORTCUT_STEPS = 4

function shuffle<T>(items: T[], random: () => number): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[items[i], items[j]] = [items[j], items[i]]
	}
	return items
}

const between = (min: number, max: number, random: () => number) => min + Math.floor(random() * (max - min + 1))

/** Picks up to `count` setback positions: none in the first squares and never two together */
function placeSetbacks(inner: number, count: number, random: () => number): Set<number> {
	const hotStart = inner - HOT_ZONE + 1
	const taken = new Set<number>()
	const fits = (i: number) => !taken.has(i - 1) && !taken.has(i + 1)
	// The hot zone always holds one, so the last stretch is never a free ride
	taken.add(between(hotStart, inner, random))
	const candidates = shuffle(Array.from({ length: inner - SAFE_START }, (_, k) => k + SAFE_START + 1), random)
	for (const i of candidates) {
		if (taken.size >= count) break
		if (!taken.has(i) && fits(i)) taken.add(i)
	}
	return taken
}

export function generateBoard(length: BoardLength, random: () => number): Square[] {
	const size = BOARD_SIZES[length]
	const inner = size - 2
	const hotStart = inner - HOT_ZONE + 1
	const board: Square[] = Array.from({ length: size }, () => ({ kind: 'neutral' as SquareKind }))
	board[0] = { kind: 'start' }
	board[size - 1] = { kind: 'goal' }

	const setbacks = placeSetbacks(inner, Math.round(inner * 0.12), random)
	for (const i of setbacks) board[i] = { kind: 'back', steps: i >= hotStart ? MAX_SETBACK : between(1, MAX_SETBACK, random) }

	// Shortcuts stay away from the goal so they never jump straight over the hot zone
	const free = () => shuffle(board.map((_, i) => i).filter((i) => i > 0 && i < size - 1 && board[i].kind === 'neutral'), random)
	const shortcutSpots = free().filter((i) => i < hotStart - SHORTCUT_STEPS)
	for (const i of shortcutSpots.slice(0, size >= 30 ? 2 : 1)) board[i] = { kind: 'shortcut', steps: SHORTCUT_STEPS }

	const specials: SquareKind[] = [
		...Array(Math.round(inner * 0.2)).fill('forward'),
		...Array(Math.max(1, Math.round(inner * 0.07))).fill('bis'),
		...Array(Math.max(1, Math.round(inner * 0.05))).fill('swap'),
		...Array(Math.max(1, Math.round(inner * 0.05))).fill('steal'),
	]
	const spots = free()
	specials.forEach((kind, k) => {
		const i = spots[k]
		if (i === undefined) return
		board[i] = kind === 'forward' ? { kind, steps: i >= hotStart ? 3 : between(1, 3, random) } : { kind }
	})
	return board
}
