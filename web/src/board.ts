// Board generation for La Gira. A new board every game, but always fair: the same mix of
// squares, no two setbacks in a row, none right after the start, and a riskier stretch near
// the goal. Pure: all randomness comes in through `random`.
import { BoardLength, type Square, type SquareKind } from './types'

export const BOARD_SIZES: Record<BoardLength, number> = { [BoardLength.Short]: 20, [BoardLength.Medium]: 30, [BoardLength.Long]: 40 }
/** A setback never sends anyone back more than this (rule: punishments stay short) */
export const MAX_SETBACK = 3
const SAFE_START = 3
const HOT_ZONE = 5
const SHORTCUT_STEPS = 4

/** Where the tour ends. `name` goes on the board; `phrase` fits after a verb («llena el Bernabéu») */
export const VENUES = [
	{ name: 'Wembley', phrase: 'Wembley' },
	{ name: 'Bernabéu', phrase: 'el Bernabéu' },
	{ name: 'Madison Sq. Garden', phrase: 'el Madison Square Garden' },
	{ name: 'Maracaná', phrase: 'el Maracaná' },
	{ name: 'Estadio Azteca', phrase: 'el Estadio Azteca' },
	{ name: 'Hollywood Bowl', phrase: 'el Hollywood Bowl' },
	{ name: 'Tokyo Dome', phrase: 'el Tokyo Dome' },
	{ name: 'Royal Albert Hall', phrase: 'el Royal Albert Hall' },
	{ name: 'Palau Sant Jordi', phrase: 'el Palau Sant Jordi' },
	{ name: 'Monumental', phrase: 'el Monumental' },
] as const

/** The venue a board ends at. A board from an older snapshot has none and gets a plain stadium. */
export function venueOf(board: Square[]): { name: string; phrase: string } {
	return VENUES[board.at(-1)?.venue ?? -1] ?? { name: 'Estadio', phrase: 'el estadio' }
}

function shuffle<T>(items: T[], random: () => number): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[items[i], items[j]] = [items[j], items[i]]
	}
	return items
}

const between = (min: number, max: number, random: () => number) => min + Math.floor(random() * (max - min + 1))

/** Shortcuts stay away from the goal so they never jump straight over the last stretch */
export function shortcutFits(index: number, size: number): boolean {
	const hotStart = size - 2 - HOT_ZONE + 1
	return index < hotStart - SHORTCUT_STEPS
}

/** What a surprise square can turn out to be, all equally likely */
export const SURPRISES = ['forward', 'back', 'shortcut', 'bis', 'swap', 'steal'] as const
export type Surprise = (typeof SURPRISES)[number]

/**
 * The effect hidden in a surprise square, drawn when someone lands on it. The player in last
 * place never draws a setback (rule: the last one gets help), a setback stays short, and a
 * shortcut only comes up where a real shortcut square could be.
 */
export function drawSurprise(random: () => number, where: { isLast: boolean; shortcutFits: boolean }): Square {
	const pool = SURPRISES.filter((kind) => !(kind === 'back' && where.isLast) && !(kind === 'shortcut' && !where.shortcutFits))
	const kind = pool[Math.floor(random() * pool.length)]
	if (kind === 'forward' || kind === 'back') return { kind, steps: between(1, MAX_SETBACK, random) }
	if (kind === 'shortcut') return { kind, steps: SHORTCUT_STEPS }
	return { kind }
}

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

	const free = () => shuffle(board.map((_, i) => i).filter((i) => i > 0 && i < size - 1 && board[i].kind === 'neutral'), random)
	const shortcutSpots = free().filter((i) => shortcutFits(i, size))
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
	// Surprises may hide a setback, so they keep out of the first squares like setbacks do
	const surpriseSpots = free().filter((i) => i > SAFE_START)
	for (const i of surpriseSpots.slice(0, Math.max(1, Math.round(inner * 0.06)))) board[i] = { kind: 'surprise' }
	board[size - 1].venue = between(0, VENUES.length - 1, random)
	return board
}
