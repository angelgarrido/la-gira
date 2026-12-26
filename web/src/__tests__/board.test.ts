import { describe, expect, it } from 'vitest'
import { BOARD_SIZES, MAX_SETBACK, generateBoard } from '../board'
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
			for (const kind of ['forward', 'back', 'shortcut', 'swap', 'steal', 'bis'] as const) expect(kinds).toContain(kind)
			expect(kinds.filter((kind) => kind === 'neutral').length).toBeGreaterThan(kinds.length * 0.35)
		}
	})

	it('builds a different board for a different seed', () => {
		const kinds = (seed: number) => generateBoard('medium', seeded(seed)).map((square) => square.kind).join()
		expect(kinds(1)).not.toBe(kinds(2))
	})
})
