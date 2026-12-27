// The admin's view of rooms: which requests are admin actions, who is the admin, and whether a
// room may still be entered. Pure, so the rules are tested without AWS; `store.ts` does the I/O.
import { createHash, timingSafeEqual } from 'node:crypto'
import { isRoomCode } from './token.js'

/** How long a room token is valid, and so how long a room entry must live; DynamoDB deletes it after `expires` */
export const ROOM_TTL_SECONDS = 12 * 60 * 60

/**
 * Until when a room closed now stays closed. Tokens issued before the close may last up to a full
 * token lifetime from now (a pad can join just before it), so the closed entry must outlive them.
 */
export const closedUntil = (nowSeconds: number) => nowSeconds + ROOM_TTL_SECONDS

/** Stored in the table as text, so the values never change */
export enum RoomStatus {
	Open = 'open',
	Closed = 'closed',
}
export interface RoomEntry {
	status: RoomStatus
	/** Seconds since the epoch */
	expires: number
}
export interface ListedRoom extends RoomEntry {
	code: string
	/** Seconds since the epoch */
	createdAt: number
}

export enum AdminActionKind {
	List = 'list',
	Close = 'close',
	Block = 'block',
}
export type AdminAction = { action: AdminActionKind.List } | { action: AdminActionKind.Close | AdminActionKind.Block; room: string }

/** The admin action a request asks for, or null when it is not one */
export function adminRoute(method: string, path: string): AdminAction | null {
	if (method === 'GET' && path === 'admin/rooms') return { action: AdminActionKind.List }
	const match = /^admin\/rooms\/([^/]+)\/(close|block)$/.exec(path)
	if (method !== 'POST' || !match) return null
	const room = match[1].toUpperCase()
	const action = match[2] === 'close' ? AdminActionKind.Close : AdminActionKind.Block
	return isRoomCode(room) ? { action, room } : null
}

/**
 * Whether `given` is the admin key. Hashing both sides first makes the comparison take the same
 * time whatever their lengths, so the key can't be guessed character by character.
 */
export function isAdminKey(given: string | undefined, key: string): boolean {
	if (!key || !given) return false
	const digest = (text: string) => createHash('sha256').update(text).digest()
	return timingSafeEqual(digest(given), digest(key))
}

/**
 * Whether a room may be entered. A blocked code is always closed. An unknown room stays open:
 * tokens are signed, so it is real, just older than the table or already forgotten.
 */
export function roomVerdict(room: RoomEntry | undefined, blocked: boolean, nowSeconds: number): RoomStatus {
	if (blocked) return RoomStatus.Closed
	// DynamoDB removes expired entries some time after `expires`, not at once
	if (!room || room.expires <= nowSeconds) return RoomStatus.Open
	return room.status
}
