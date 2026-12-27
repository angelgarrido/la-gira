import { describe, expect, it } from 'vitest'
import { AdminActionKind, ROOM_TTL_SECONDS, RoomStatus, adminRoute, closedUntil, isAdminKey, roomVerdict } from '../rooms'

const KEY = 'a'.repeat(64)

describe('admin key', () => {
	it.each([
		['the right key', KEY, true],
		['another key of the same length', 'b'.repeat(64), false],
		['a prefix of the key', KEY.slice(0, 10), false],
		['nothing', undefined, false],
		['an empty key', '', false],
	])('%s', (_name, given, expected) => {
		expect(isAdminKey(given, KEY)).toBe(expected)
	})

	it('never accepts anything while no admin key is configured', () => {
		expect(isAdminKey('', '')).toBe(false)
		expect(isAdminKey(undefined, '')).toBe(false)
	})
})

describe('admin routes', () => {
	it.each([
		['GET', 'admin/rooms', { action: AdminActionKind.List }],
		['POST', 'admin/rooms/BCDFG/close', { action: AdminActionKind.Close, room: 'BCDFG' }],
		['POST', 'admin/rooms/bcdfg/block', { action: AdminActionKind.Block, room: 'BCDFG' }],
		['GET', 'admin/rooms/BCDFG/close', null],
		['POST', 'admin/rooms/AEIOU/close', null],
		['POST', 'admin/rooms/BCDFG/delete', null],
		['POST', 'rooms', null],
	] as const)('%s %s', (method, path, expected) => {
		expect(adminRoute(method, path)).toEqual(expected)
	})
})

describe('who may enter a room', () => {
	const now = 1_000_000
	it.each([
		['a room nobody closed', { status: RoomStatus.Open, expires: now + 60 }, false, RoomStatus.Open],
		['a closed room', { status: RoomStatus.Closed, expires: now + 60 }, false, RoomStatus.Closed],
		['a blocked code', { status: RoomStatus.Open, expires: now + 60 }, true, RoomStatus.Closed],
		['a blocked code with no room', undefined, true, RoomStatus.Closed],
		// Rooms made before the table existed, or whose entry already expired, stay usable
		['a room the table does not know', undefined, false, RoomStatus.Open],
		['a room whose entry has expired but is not yet deleted', { status: RoomStatus.Closed, expires: now - 1 }, false, RoomStatus.Open],
	] as const)('%s', (_name, room, blocked, expected) => {
		expect(roomVerdict(room, blocked, now)).toBe(expected)
	})
})

describe('closing a room', () => {
	it('lasts at least as long as any token issued before the close, however late it comes', () => {
		const created = 1_000_000
		// A pad joins near the end of the room's first 12 hours, and the admin closes it just after
		const joinedAt = created + 10 * 3600
		const tokenExpires = joinedAt + ROOM_TTL_SECONDS
		const closedAt = created + 11 * 3600
		const entry = { status: RoomStatus.Closed, expires: closedUntil(closedAt) }
		expect(entry.expires).toBeGreaterThanOrEqual(tokenExpires)
		expect(roomVerdict(entry, false, tokenExpires - 1)).toBe(RoomStatus.Closed)
	})
})
