import { describe, expect, it } from 'vitest'
import { BOARD_SIZES } from '../board'
import { roadPath, routePoints, stopsPerRow, townSigns, TOWNS } from '../route'

const sizes = Object.values(BOARD_SIZES)

describe('tour road', () => {
	it.each(sizes)('places one stop per square inside the board for %i squares', (total) => {
		const points = routePoints(total)
		expect(points).toHaveLength(total)
		for (const point of points) {
			expect(point.x).toBeGreaterThanOrEqual(5)
			expect(point.x).toBeLessThanOrEqual(95)
			expect(point.y).toBeGreaterThanOrEqual(10)
			expect(point.y).toBeLessThanOrEqual(92)
		}
	})

	it.each(sizes)('starts at the bottom left and ends higher up for %i squares', (total) => {
		const points = routePoints(total)
		expect(points[0].x).toBeLessThan(20)
		expect(points[0].y).toBeGreaterThan(75)
		expect(points.at(-1)!.y).toBeLessThan(30)
	})

	it.each(sizes)('keeps stops apart so tokens and icons never overlap for %i squares', (total) => {
		const points = routePoints(total)
		for (let a = 0; a < points.length; a++) {
			for (let b = a + 1; b < points.length; b++) {
				// The board is about 16:9, so a vertical percent is worth roughly 0.56 horizontal ones
				const distance = Math.hypot(points[a].x - points[b].x, (points[a].y - points[b].y) * 0.56)
				expect(distance).toBeGreaterThan(7)
			}
		}
	})

	it('draws a single smooth path with a curve to every stop and every turn', () => {
		const total = 30
		const perRow = stopsPerRow(total)
		const path = roadPath(routePoints(total), perRow)
		const turns = Math.ceil(total / perRow) - 1
		expect(path.startsWith('M8 84')).toBe(true)
		expect(path.match(/C/g)).toHaveLength(total - 1 + turns)
		expect(path).not.toContain('NaN')
	})

	it('draws nothing for a road with a single stop', () => {
		expect(roadPath(routePoints(1), 7)).toBe('')
	})

	it('puts town signs only on plain squares, spread out', () => {
		const kinds = Array.from({ length: 30 }, (_, i) => (i % 5 === 0 ? 'forward' : 'neutral'))
		const signs = townSigns(kinds)
		const indexes = [...signs.keys()]
		expect(indexes.length).toBeGreaterThan(2)
		for (const index of indexes) expect(kinds[index]).toBe('neutral')
		for (let i = 1; i < indexes.length; i++) expect(indexes[i] - indexes[i - 1]).toBeGreaterThanOrEqual(6)
		expect(new Set(signs.values()).size).toBe(signs.size)
	})

	it('never uses more signs than there are towns', () => {
		const signs = townSigns(Array.from({ length: 200 }, () => 'neutral'))
		expect(signs.size).toBe(TOWNS.length)
	})
})
