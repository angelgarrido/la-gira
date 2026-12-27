import { describe, expect, it } from 'vitest'
import { padCommand } from '../pads'
import { SCREEN } from '../types'

describe('padCommand', () => {
	it('passes a command from a phone on to the engine', () => {
		expect(padCommand({ t: 'cmd', pad: 'p1', player: 2, cmd: { a: 'buzz' } })).toEqual({ player: 2, cmd: { a: 'buzz' } })
	})

	it('refuses a phone claiming to be the screen, which could then judge its own answer', () => {
		expect(padCommand({ t: 'cmd', pad: 'p1', player: SCREEN, cmd: { a: 'judge', ok: true } })).toBeNull()
	})

	it.each([
		['a hello', { t: 'hello', pad: 'p1', player: 1 }],
		['no command', { t: 'cmd', pad: 'p1', player: 1 }],
		['a null command', { t: 'cmd', pad: 'p1', player: 1, cmd: null }],
		['a command with no action', { t: 'cmd', pad: 'p1', player: 1, cmd: {} }],
		['a command that is text', { t: 'cmd', pad: 'p1', player: 1, cmd: 'buzz' }],
		['a player that is text', { t: 'cmd', pad: 'p1', player: '1', cmd: { a: 'buzz' } }],
		['a negative player', { t: 'cmd', pad: 'p1', player: -2, cmd: { a: 'buzz' } }],
		['a player that is not whole', { t: 'cmd', pad: 'p1', player: 0.5, cmd: { a: 'buzz' } }],
		['no message', null],
	])('ignores %s', (_name, message) => {
		expect(padCommand(message)).toBeNull()
	})
})
