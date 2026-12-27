// Copied from moviola functions/src/__tests__/token.test.ts
import { describe, expect, it } from 'vitest'
import { isRoomCode, newRoomCode, signToken, verifyToken } from '../token'
import { grantsFor } from '../topics'

const SECRET = 'secreto-de-prueba'
const future = Math.floor(Date.now() / 1000) + 60

describe('room token', () => {
	it('accepts its own token and rejects a tampered, expired or foreign-key one', () => {
		const token = signToken({ room: 'BCDFG', role: 'pad', exp: future }, SECRET)
		expect(verifyToken(token, SECRET)).toMatchObject({ room: 'BCDFG', role: 'pad' })
		const [, signature] = token.split('.')
		const forged = `${Buffer.from(JSON.stringify({ room: 'BCDFG', role: 'host', exp: future })).toString('base64url')}.${signature}`
		expect(verifyToken(forged, SECRET)).toBeNull()
		expect(verifyToken(token, 'otro-secreto')).toBeNull()
		expect(verifyToken(signToken({ room: 'BCDFG', role: 'pad', exp: 1 }, SECRET), SECRET)).toBeNull()
		expect(verifyToken('basura', SECRET)).toBeNull()
	})

	it('generates valid room codes', () => {
		const code = newRoomCode((max) => Math.floor(Math.random() * max))
		expect(isRoomCode(code)).toBe(true)
		expect(isRoomCode('abcde')).toBe(false)
		expect(isRoomCode('BCD/+')).toBe(false)
	})
})

describe('permissions by role', () => {
	it('only the screen publishes state and only controllers send commands', () => {
		const prefix = 'moviola/dev'
		expect(grantsFor('host', prefix, 'BCDFG')).toEqual({ subscribe: ['moviola/dev/BCDFG/cmd'], publish: ['moviola/dev/BCDFG/state'] })
		expect(grantsFor('pad', prefix, 'BCDFG')).toEqual({ subscribe: ['moviola/dev/BCDFG/state'], publish: ['moviola/dev/BCDFG/cmd'] })
		expect(grantsFor('viewer', prefix, 'BCDFG')).toEqual({ subscribe: ['moviola/dev/BCDFG/state'], publish: [] })
	})
})
