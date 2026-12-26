import { describe, expect, it } from 'vitest'
import { BOARD_SIZES, MAX_SETBACK, SURPRISES, VENUES, drawSurprise, generateBoard, shortcutFits, venueOf } from '../board'
import type { BoardLength } from '../types'
import { seeded } from './helpers'

const LENGTHS: BoardLength[] = ['short', 'medium', 'long']
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1)

describe('board generation', () => {
	it.each(LENGTHS)('a %s board starts at the start, ends at the goal and has the right size', (length) => {
		const board = generateBoard(length, seeded(3))
		expect(board).toHaveLength(BOARD_SIZES[length])
		expect(board[0].kind).toBe('start')
		expect(board.at(-1)!.kind).toBe('goal')
		expect(board.slice(1, -1).some((square) => square.kind === 'start' || square.kind === 'goal')).toBe(false)
	})

	it.each(LENGTHS)('a %s board never has two setbacks together nor one right after the start', (length) => {
		for (const seed of SEEDS) {
			const board = generateBoard(length, seeded(seed))
			const setbacks = board.map((square, i) => (square.kind === 'back' ? i : -1)).filter((i) => i >= 0)
			expect(setbacks.every((i) => i > 3)).toBe(true)
			expect(setbacks.every((i) => !setbacks.includes(i + 1))).toBe(true)
			expect(board.every((square) => square.kind !== 'back' || (square.steps! >= 1 && square.steps! <= MAX_SETBACK))).toBe(true)
		}
	})

	it('always puts a setback in the last stretch and keeps shortcuts out of it', () => {
		for (const seed of SEEDS) {
			const board = generateBoard('medium', seeded(seed))
			const hot = board.slice(-6, -1)
			expect(hot.some((square) => square.kind === 'back')).toBe(true)
			expect(hot.some((square) => square.kind === 'shortcut')).toBe(false)
		}
	})

	it('always offers every kind of special square, and mostly plain ones', () => {
		for (const seed of SEEDS) {
			const kinds = generateBoard('medium', seeded(seed)).map((square) => square.kind)
			for (const kind of ['forward', 'back', 'shortcut', 'swap', 'steal', 'bis', 'surprise'] as const) expect(kinds).toContain(kind)
			expect(kinds.filter((kind) => kind === 'neutral').length).toBeGreaterThan(kinds.length * 0.35)
		}
	})

	it.each(LENGTHS)('a %s board has surprise squares, none right after the start, and they hide their effect', (length) => {
		for (const seed of SEEDS) {
			const board = generateBoard(length, seeded(seed))
			const surprises = board.map((square, i) => (square.kind === 'surprise' ? i : -1)).filter((i) => i >= 0)
			expect(surprises.length).toBeGreaterThanOrEqual(1)
			// 3 is the board's safe start: the same squares setbacks keep out of
			expect(surprises.every((i) => i > 3)).toBe(true)
			// The effect is drawn on landing, so the public board holds nothing about it
			expect(surprises.every((i) => board[i].steps === undefined)).toBe(true)
		}
	})

	it('builds a different board for a different seed', () => {
		const kinds = (seed: number) => generateBoard('medium', seeded(seed)).map((square) => square.kind).join()
		expect(kinds(1)).not.toBe(kinds(2))
	})
})

describe('the final venue', () => {
	it.each(Object.keys(BOARD_SIZES) as BoardLength[])('ends a %s tour at one of the famous venues', (length) => {
		const board = generateBoard(length, seeded(7))
		const goal = board.at(-1)!
		expect(goal.kind).toBe('goal')
		expect(VENUES[goal.venue!]).toBeDefined()
		// Only the goal carries a venue
		expect(board.slice(0, -1).every((square) => square.venue === undefined)).toBe(true)
	})

	it('changes from game to game', () => {
		const venues = new Set(Array.from({ length: 40 }, (_, seed) => generateBoard('medium', seeded(seed + 1)).at(-1)!.venue))
		expect(venues.size).toBeGreaterThan(3)
	})

	it('falls back to a plain stadium for a board without a venue', () => {
		expect(venueOf([{ kind: 'start' }, { kind: 'goal' }])).toEqual({ name: 'Estadio', phrase: 'el estadio' })
		const board = generateBoard('short', seeded(3))
		expect(venueOf(board)).toBe(VENUES[board.at(-1)!.venue!])
	})

	it('names every venue for the board and for a sentence', () => {
		for (const venue of VENUES) {
			expect(venue.name.length).toBeGreaterThan(0)
			expect(venue.name.length).toBeLessThanOrEqual(18)
			expect(venue.phrase).toContain(venue.name.split(' ')[0])
		}
	})
})

describe('surprise draw', () => {
	/** A random source that returns the given values in turn */
	const sequence = (...values: number[]) => () => values.shift() ?? 0

	it('can reveal every kind of special square, and nothing plain', () => {
		const kinds = new Set(Array.from({ length: SURPRISES.length }, (_, k) => drawSurprise(sequence((k + 0.5) / SURPRISES.length, 0), { isLast: false, shortcutFits: true }).kind))
		expect([...kinds].sort()).toEqual(['back', 'bis', 'forward', 'shortcut', 'steal', 'swap'])
	})

	it.each([0, 0.5, 0.999])('gives pushes and setbacks between 1 and the max setback (random %s)', (value) => {
		for (let k = 0; k < SURPRISES.length; k++) {
			const square = drawSurprise(sequence((k + 0.5) / SURPRISES.length, value), { isLast: false, shortcutFits: true })
			if (square.kind === 'forward' || square.kind === 'back') {
				expect(square.steps).toBeGreaterThanOrEqual(1)
				expect(square.steps).toBeLessThanOrEqual(MAX_SETBACK)
			}
		}
	})

	it('never sets back the player in last place', () => {
		for (let k = 0; k < 100; k++) expect(drawSurprise(sequence(k / 100, 0.5), { isLast: true, shortcutFits: true }).kind).not.toBe('back')
	})

	it('never reveals a shortcut where a shortcut would jump over the last stretch', () => {
		for (let k = 0; k < 100; k++) expect(drawSurprise(sequence(k / 100, 0.5), { isLast: false, shortcutFits: false }).kind).not.toBe('shortcut')
	})

	it.each(LENGTHS)('on a %s board, shortcuts fit exactly where the board places them', (length) => {
		for (const seed of SEEDS) {
			const board = generateBoard(length, seeded(seed))
			board.forEach((square, i) => { if (square.kind === 'shortcut') expect(shortcutFits(i, board.length)).toBe(true) })
			// The last stretch never has room for one
			expect(shortcutFits(board.length - 6, board.length)).toBe(false)
		}
	})
})
