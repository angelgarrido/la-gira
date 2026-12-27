import { describe, expect, it } from 'vitest'
import { MINI_IDS, PLAY_MODE_LABELS, playMode } from '../minis'
import { PlayMode, type MiniId } from '../types'

describe('how each minigame is played', () => {
	it.each([
		['fragmento', 2, PlayMode.Solo],
		['quiz', 8, PlayMode.Solo],
		['linea', 4, PlayMode.Solo],
		['duelo', 2, PlayMode.Duel],
		['duelo', 8, PlayMode.Duel],
		['mimica', 3, PlayMode.Together],
		['mimica', 4, PlayMode.Teams],
		['tararea', 8, PlayMode.Teams],
		['recitala', 4, PlayMode.Teams],
		// One canvas: drawing is never in teams
		['dibuja', 8, PlayMode.Together],
	] as [MiniId, number, PlayMode][])('%s with %i players: %s', (id, players, expected) => {
		expect(playMode(id, players)).toBe(expected)
	})

	it('every minigame has a mode with a label', () => {
		for (const id of MINI_IDS) expect(PLAY_MODE_LABELS[playMode(id, 4)].length).toBeGreaterThan(0)
	})
})
