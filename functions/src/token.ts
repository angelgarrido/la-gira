// Copied from moviola functions/src/token.ts
// Room token: `payload.signature` with HMAC-SHA256. No database: the backend only signs,
// and whoever holds a valid token for a room may enter it with that role.
import { createHmac, timingSafeEqual } from 'node:crypto'

export type Role = 'host' | 'pad' | 'viewer'
export interface Claims {
	room: string
	role: Role
	/** Expiry in seconds since the epoch */
	exp: number
}

const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('base64url')

export function signToken(claims: Claims, secret: string): string {
	const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
	return `${payload}.${sign(payload, secret)}`
}

export function verifyToken(token: string, secret: string, nowSeconds = Date.now() / 1000): Claims | null {
	const [payload, signature] = token.split('.')
	if (!payload || !signature) return null
	const expected = Buffer.from(sign(payload, secret))
	const given = Buffer.from(signature)
	if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
	try {
		const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Claims
		return claims.exp > nowSeconds && isRoomCode(claims.room) ? claims : null
	} catch {
		return null
	}
}

// No vowels and no look-alike characters (0/O, 1/I): easy to read aloud, and no accidental words
const ROOM_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789'
export const ROOM_CODE_LENGTH = 5

export function newRoomCode(random: (max: number) => number): string {
	return Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_ALPHABET[random(ROOM_ALPHABET.length)]).join('')
}

export function isRoomCode(code: unknown): code is string {
	return typeof code === 'string' && code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_ALPHABET.includes(c))
}
