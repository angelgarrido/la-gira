// The shape of the tour road: where each square sits on the screen and the curve that joins them.
// Pure geometry in percentages of the board, so every device draws the same road at any size.

export interface Point { x: number; y: number }

const LEFT = 8
const RIGHT = 92
const BOTTOM = 84
const TOP = 17
/** How far the road swings up and down inside a row, so it reads as a winding road and not a grid */
const WOBBLE = 4
/** How far a turn between two rows bulges past the last stop */
const TURN_BULGE = 5.5

/** Stops per row: short tours get fewer so the stops stay big */
export function stopsPerRow(total: number) {
	if (total <= 20) return 7
	if (total <= 30) return 8
	return 10
}

/** One point per square. The road starts bottom left and climbs, turning at the end of each row. */
export function routePoints(total: number): Point[] {
	const perRow = stopsPerRow(total)
	const rows = Math.ceil(total / perRow)
	const rowGap = rows > 1 ? (BOTTOM - TOP) / (rows - 1) : 0
	const points: Point[] = []
	for (let index = 0; index < total; index++) {
		const row = Math.floor(index / perRow)
		const along = index % perRow
		const leftToRight = row % 2 === 0
		const fraction = along / (perRow - 1)
		const x = leftToRight ? LEFT + fraction * (RIGHT - LEFT) : RIGHT - fraction * (RIGHT - LEFT)
		const y = BOTTOM - row * rowGap - Math.sin(fraction * Math.PI * 2) * WOBBLE
		points.push({ x: round(x), y: round(y) })
	}
	return points
}

const round = (n: number) => Math.round(n * 100) / 100

/** The stops plus an extra point on each turn, so the road swings out instead of climbing straight up */
function withTurns(points: Point[], perRow: number) {
	const path: Point[] = []
	points.forEach((point, index) => {
		path.push(point)
		const next = points[index + 1]
		const endsRow = (index + 1) % perRow === 0
		if (!next || !endsRow) return
		const outward = point.x > 50 ? TURN_BULGE : -TURN_BULGE
		path.push({ x: point.x + outward, y: (point.y + next.y) / 2 })
	})
	return path
}

/** A smooth SVG path through every stop (Catmull-Rom splines written as cubic Béziers) */
export function roadPath(points: Point[], perRow: number) {
	const path = withTurns(points, perRow)
	if (path.length < 2) return ''
	let d = `M${path[0].x} ${path[0].y}`
	for (let i = 0; i < path.length - 1; i++) {
		const before = path[i - 1] ?? path[i]
		const from = path[i]
		const to = path[i + 1]
		const after = path[i + 2] ?? to
		const c1 = { x: from.x + (to.x - before.x) / 6, y: from.y + (to.y - before.y) / 6 }
		const c2 = { x: to.x - (after.x - from.x) / 6, y: to.y - (after.y - from.y) / 6 }
		d += ` C${round(c1.x)} ${round(c1.y)} ${round(c2.x)} ${round(c2.y)} ${to.x} ${to.y}`
	}
	return d
}

/** Made-up towns along the tour. They are scenery only. */
export const TOWNS = ['Villarriba del Compás', 'Puerto Estribillo', 'San Bemol', 'Los Altavoces', 'Valdefalsete', 'Castro Maracas', 'Santa Clave de Sol']
const TOWN_EVERY = 6

/** Which squares carry a town sign: plain squares only, spread along the road */
export function townSigns(kinds: string[]): Map<number, string> {
	const signs = new Map<number, string>()
	let sinceLast = TOWN_EVERY - 2
	kinds.forEach((kind, index) => {
		sinceLast++
		if (kind !== 'neutral' || sinceLast < TOWN_EVERY || signs.size >= TOWNS.length) return
		signs.set(index, TOWNS[signs.size])
		sinceLast = 0
	})
	return signs
}
