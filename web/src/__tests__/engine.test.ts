import { describe, expect, it } from 'vitest'
import { DEMO_TRACKS, demoMusic } from '../demo'
import { ACT_MS, ACT_POINTS, AUDIO_SECONDS, BIS_PENALTY, BUZZ_ITEMS, CHOOSER_EVERY, DICE, Gira, MAX_PLAYERS, STEAL_STEPS, STEP_VALUES, WRONG_BUZZ } from '../engine'
import { venueOf } from '../board'
import { BoardLength, type GiraSnapshot, type MiniId, MusicProvider, type MusicSource, SCREEN, type Square } from '../types'
import { manualClock, seeded } from './helpers'

async function newGame(players = 4, music: MusicSource = demoMusic, seed = 11) {
	const clock = manualClock()
	const snapshots: GiraSnapshot[] = []
	const game = new Gira({ music, sleep: clock.sleep, now: clock.now, random: seeded(seed), onChange: (s) => snapshots.push(s) }, 'TEST1')
	while (game.snap.players.length < players) game.addPlayer()
	await game.start()
	return { game, clock, snapshots, s: game.snap }
}

/** Forces the minigame of the round (the wheel is random) and starts it */
async function play(game: Gira, id: MiniId) {
	game.snap.phase = 'wheel'
	game.snap.mini = { id, item: 0, items: 0 }
	await game.command(SCREEN, { a: 'go' })
}

/** The answer the engine keeps to itself, read from its private state for the tests only */
const secretAnswer = (game: Gira) => (game as any).answer as { text: string; detail?: string }
const points = (game: Gira) => game.snap.players.map((p) => p.points)

/** Answers the current buzzer item: `who` buzzes and someone else marks it */
async function answer(game: Gira, who: number, ok: boolean) {
	const judge = game.snap.players.find((p) => p.id !== who)!.id
	await game.command(who, { a: 'buzz' })
	await game.command(judge, { a: 'show' })
	await game.command(judge, { a: 'judge', ok })
}

describe('lobby', () => {
	it('gives every player a different name, colour and character, up to the limit', () => {
		const game = new Gira({ music: demoMusic, sleep: async () => {}, now: () => 0, random: seeded(2), onChange: () => {} }, 'TEST1')
		for (let i = 0; i < 20; i++) game.addPlayer()
		const { players } = game.snap
		expect(players).toHaveLength(MAX_PLAYERS)
		expect(new Set(players.map((p) => p.name)).size).toBe(MAX_PLAYERS)
		expect(new Set(players.map((p) => p.color)).size).toBe(MAX_PLAYERS)
		expect(new Set(players.map((p) => p.avatar)).size).toBe(MAX_PLAYERS)
	})

	it('renames, changes character, counts pads and never drops below two players', () => {
		const game = new Gira({ music: demoMusic, sleep: async () => {}, now: () => 0, random: seeded(2), onChange: () => {} }, 'TEST1')
		const before = game.snap.players[0].avatar
		game.renamePlayer(0, '  Lola  ')
		game.renamePlayer(1, '   ')
		game.cycleAvatar(0)
		game.setPads({ 1: 2 })
		game.setOptions({ length: BoardLength.Short })
		game.removeLastPlayer()
		expect(game.snap.players).toHaveLength(2)
		expect(game.snap.players[0].name).toBe('Lola')
		expect(game.snap.players[1].name).not.toBe('')
		expect(game.snap.players[0].avatar).not.toBe(before)
		expect(game.snap.players.map((p) => p.pads)).toEqual([0, 2])
		expect(game.snap.opts.length).toBe(BoardLength.Short)
	})
})

describe('starting a game', () => {
	it('builds the board, puts everyone at the start and spins the wheel', async () => {
		const { s } = await newGame()
		expect([s.phase, s.round, s.board.length]).toEqual(['wheel', 1, 30])
		expect(s.players.every((p) => p.pos === 0 && p.points === 0)).toBe(true)
		expect(s.mini?.id).toBeTruthy()
	})

	it('goes back to the lobby with a message when the music cannot be loaded or is too short', async () => {
		const broken: MusicSource = { ...demoMusic, tracks: async () => { throw new Error('Sin conexión') } }
		const short: MusicSource = { ...demoMusic, tracks: async () => DEMO_TRACKS.slice(0, 3) }
		expect((await newGame(2, broken)).s).toMatchObject({ phase: 'lobby', error: 'Sin conexión' })
		expect((await newGame(2, short)).s).toMatchObject({ phase: 'lobby', error: 'Esa lista tiene muy pocas canciones para jugar.' })
	})

	it('never plays the same minigame twice in a row', async () => {
		const { game, s } = await newGame()
		let previous: MiniId | undefined
		for (let round = 0; round < 30; round++) {
			const id = s.mini!.id ?? s.mini!.options![0]
			if (s.mini!.options) expect(s.mini!.options).not.toContain(previous)
			else expect(id).not.toBe(previous)
			;(game as any).lastMini = id
			previous = id
			;(game as any).nextRound()
		}
	})

	it(`lets the player in last place choose the minigame every ${CHOOSER_EVERY} rounds`, async () => {
		const { game, s } = await newGame()
		s.players.forEach((p, i) => { p.pos = i === 2 ? 1 : 5 })
		;(game as any).nextRound()
		;(game as any).nextRound()
		expect(s.round).toBe(CHOOSER_EVERY)
		expect(s.mini).toMatchObject({ chooser: 2, item: 0 })
		expect(s.mini!.options).toHaveLength(3)
		await game.command(SCREEN, { a: 'go' })
		await game.command(0, { a: 'pick', id: s.mini!.options![0] })
		expect([s.phase, s.mini!.id]).toEqual(['wheel', undefined])
		await game.command(2, { a: 'pick', id: s.mini!.options![1] })
		expect(s.mini!.id).toBe(s.mini!.options![1])
	})
})

describe('buzzer minigames', () => {
	// The id comes from a phone: `players['constructor']` or `players['0']` would find something
	it.each(['constructor', '0', '__proto__', 1.5, Number.NaN, -2, 99])('ignores a command from %s, which is not a player', async (id) => {
		const { game, s } = await newGame(3)
		await play(game, 'quiz')
		const before = structuredClone(s.buzz)
		await game.command(id as never, { a: 'buzz' })
		expect(s.buzz).toEqual(before)
		expect(s.buzz!.answering).toBeUndefined()
	})

	it('starts the game with the music of the chosen provider', async () => {
		const asked: unknown[][] = []
		const music: MusicSource = { ...demoMusic, tracks: async (...args) => { asked.push(args); return DEMO_TRACKS } }
		const game = new Gira({ music, sleep: async () => {}, now: () => 0, random: seeded(2), onChange: () => {} }, 'TEST1')
		game.setOptions({ provider: MusicProvider.ITunes, category: 2 })
		await game.start()
		expect(asked).toEqual([[2, MusicProvider.ITunes]])
	})

	it('the link to buy or hear the song arrives only with the reveal', async () => {
		const linked: MusicSource = { ...demoMusic, tracks: async () => DEMO_TRACKS.map((t) => ({ ...t, link: `https://music.apple.com/es/song/${t.id}` })) }
		const { game, s } = await newGame(3, linked)
		await play(game, 'fragmento')
		expect(JSON.stringify(s)).not.toContain('music.apple.com')
		await game.command(SCREEN, { a: 'giveup' })
		expect(s.buzz!.answer!.link).toMatch(/^https:\/\/music\.apple\.com\/es\/song\/\d+$/)
	})

	it('keeps the answer out of the snapshot until someone checks it', async () => {
		const { game, snapshots, s } = await newGame()
		await play(game, 'fragmento')
		const { text } = secretAnswer(game)
		expect(JSON.stringify(snapshots.at(-1))).not.toContain(text)
		await game.command(1, { a: 'buzz' })
		expect(s.buzz!.answer).toBeUndefined()
		await game.command(0, { a: 'show' })
		expect(s.buzz!.answer!.text).toBe(text)
	})

	it('the first buzz answers, nobody marks their own answer, and a right one scores the step value', async () => {
		const { game, s } = await newGame()
		await play(game, 'fragmento')
		expect(s.buzz).toMatchObject({ step: 0, steps: 3, value: STEP_VALUES[0], stimulus: { kind: 'audio', seconds: AUDIO_SECONDS[0], play: 1 } })
		await game.command(1, { a: 'buzz' })
		await game.command(2, { a: 'buzz' })
		expect(s.buzz!.answering).toBe(1)
		await game.command(3, { a: 'judge', ok: true }) // not shown yet
		expect(s.buzz!.done).toBe(false)
		await game.command(3, { a: 'show' })
		await game.command(1, { a: 'judge', ok: true }) // own answer
		expect(s.buzz!.done).toBe(false)
		await game.command(3, { a: 'judge', ok: true })
		expect(points(game)).toEqual([0, STEP_VALUES[0], 0, 0])
		expect(s.buzz!.done).toBe(true)
	})

	it('each extra hint plays more of the song and lowers the prize', async () => {
		const { game, s } = await newGame()
		await play(game, 'fragmento')
		await game.command(SCREEN, { a: 'more' })
		expect(s.buzz).toMatchObject({ step: 1, value: STEP_VALUES[1], stimulus: { seconds: AUDIO_SECONDS[1], play: 2 } })
		await game.command(SCREEN, { a: 'again' })
		await game.command(SCREEN, { a: 'more' })
		await game.command(SCREEN, { a: 'more' }) // no more hints left
		expect(s.buzz).toMatchObject({ step: 2, value: STEP_VALUES[2], stimulus: { seconds: AUDIO_SECONDS[2], play: 4 } })
		await answer(game, 0, true)
		expect(points(game)[0]).toBe(STEP_VALUES[2])
	})

	it('a wrong answer costs a point and closes the song for everyone', async () => {
		const { game, s } = await newGame()
		await play(game, 'fragmento')
		await answer(game, 2, false)
		expect(points(game)).toEqual([0, 0, WRONG_BUZZ, 0])
		await game.command(0, { a: 'buzz' })
		expect(s.buzz).toMatchObject({ done: true, answering: 2 })
	})

	it('giving up shows the answer and nobody scores', async () => {
		const { game, s } = await newGame()
		await play(game, 'fragmento')
		await game.command(SCREEN, { a: 'giveup' })
		expect(s.buzz).toMatchObject({ done: true, answer: { text: secretAnswer(game).text } })
		expect(points(game)).toEqual([0, 0, 0, 0])
	})

	it(`plays ${BUZZ_ITEMS} songs and then hands out the dice`, async () => {
		const { game, s } = await newGame()
		await play(game, 'fragmento')
		for (let item = 1; item <= BUZZ_ITEMS; item++) {
			expect(s.mini!.item).toBe(item)
			await game.command(SCREEN, { a: 'next' }) // not finished: ignored
			expect(s.mini!.item).toBe(item)
			await answer(game, 0, true)
			await game.command(SCREEN, { a: 'next' })
		}
		expect(s.phase).toBe('dice')
		expect(s.buzz).toBeUndefined()
	})

	it('portada oculta uncovers the picture step by step', async () => {
		const { game, s } = await newGame()
		await play(game, 'portada')
		const stimulus = s.buzz!.stimulus
		expect(stimulus).toMatchObject({ kind: 'image', level: 0 })
		if (stimulus.kind !== 'image') throw new Error('expected an image')
		expect([...stimulus.tiles].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i))
		await game.command(SCREEN, { a: 'more' })
		expect(s.buzz).toMatchObject({ value: STEP_VALUES[1], stimulus: { level: 1 } })
	})

	it('adivina la letra shows lines with gaps and reveals them complete', async () => {
		const { game, s } = await newGame()
		await play(game, 'letra')
		const stimulus = s.buzz!.stimulus
		if (stimulus.kind !== 'lyrics') throw new Error('expected lyrics')
		expect(stimulus.lines).toHaveLength(4)
		expect(stimulus.lines.every((line) => line.includes('·'))).toBe(true)
		expect(s.buzz).toMatchObject({ steps: 1, value: 2 })
		await answer(game, 1, true)
		expect(s.buzz!.answer!.lines!.every((line) => !line.includes('·'))).toBe(true)
		expect(points(game)[1]).toBe(2)
	})

	it('adivina la letra falls back to a sound clip when no song has lyrics', async () => {
		const mute: MusicSource = { ...demoMusic, lyrics: async () => null }
		const { game, s } = await newGame(4, mute)
		await play(game, 'letra')
		expect(s.buzz!.stimulus.kind).toBe('audio')
	})

	it('duelo picks two rivals and only they can buzz; everyone else judges', async () => {
		const { game, s } = await newGame(4)
		await play(game, 'duelo')
		const duel = s.mini!.duel!
		expect(duel).toHaveLength(2)
		expect(duel[0]).not.toBe(duel[1])
		expect(s.buzz!.stimulus.kind).toBe('audio')
		expect(s.buzz!.prompt).toContain(s.players[duel[0]].name)
		const onlooker = s.players.find((p) => !duel.includes(p.id))!.id
		await game.command(onlooker, { a: 'buzz' })
		expect(s.buzz!.answering).toBeUndefined()
		await game.command(duel[1], { a: 'buzz' })
		expect(s.buzz!.answering).toBe(duel[1])
		await game.command(onlooker, { a: 'show' })
		await game.command(onlooker, { a: 'judge', ok: true })
		expect(points(game)[duel[1]]).toBe(STEP_VALUES[0])
		expect(points(game).filter((_, id) => !duel.includes(id))).toEqual([0, 0])
	})

	it('the same two rivals play the whole duel', async () => {
		const { game, s } = await newGame(4)
		await play(game, 'duelo')
		const duel = [...s.mini!.duel!]
		await game.command(SCREEN, { a: 'giveup' })
		await game.command(SCREEN, { a: 'next' })
		expect(s.mini!.item).toBe(2)
		expect(s.mini!.duel).toEqual(duel)
	})

	it.each([[2, 1], [3, 4], [4, 7], [5, 2], [8, 9]])('nobody duels twice before everyone has duelled once (%i players, seed %i)', async (players, seed) => {
		const { game, s } = await newGame(players, demoMusic, seed)
		const duellists: number[] = []
		for (let round = 0; round < Math.ceil(players / 2); round++) {
			await play(game, 'duelo')
			duellists.push(...s.mini!.duel!)
			s.mini!.item = s.mini!.items // skip the songs: only who duels matters here
		}
		const firstRound = duellists.slice(0, players)
		expect(new Set(firstRound).size).toBe(players)
	})

	it('línea de tiempo shows four songs without their years and reveals them oldest first', async () => {
		const { game, s } = await newGame(3)
		await play(game, 'linea')
		const stim = s.buzz!.stimulus
		expect(stim.kind).toBe('timeline')
		if (stim.kind !== 'timeline') return
		expect(stim.songs.map((song) => song.label)).toEqual(['A', 'B', 'C', 'D'])
		// The year is the answer: the songs shown carry nothing else than these fields, and nothing has been revealed
		for (const song of stim.songs) expect(Object.keys(song).sort()).toEqual(['artist', 'cover', 'label', 'title'])
		expect(s.buzz!.answer).toBeUndefined()
		expect(s.buzz!.value).toBe(2)
		await answer(game, 1, true)
		const lines = s.buzz!.answer!.lines!
		expect(lines).toHaveLength(4)
		const shownYears = lines.map((line) => Number(line.match(/\((\d{4})\)$/)![1]))
		expect(shownYears).toEqual([...shownYears].sort((a, b) => a - b))
		expect(s.buzz!.answer!.text).toBe(lines.map((line) => line[0]).join(' · '))
		expect(points(game)[1]).toBe(2)
	})

	describe('línea de tiempo ordered on the phone', () => {
		const timeline = (game: Gira) => {
			const stim = game.snap.buzz!.stimulus
			if (stim.kind !== 'timeline') throw new Error('not a timeline')
			return stim
		}
		const rightOrder = (game: Gira) => secretAnswer(game).text.split(' · ')

		it('starts in the order shown and follows the answerer live', async () => {
			const { game, s } = await newGame(3)
			await play(game, 'linea')
			expect(timeline(game).order).toEqual(['A', 'B', 'C', 'D'])
			await game.command(1, { a: 'buzz' })
			await game.command(1, { a: 'order', labels: ['D', 'C', 'B', 'A'] })
			expect(timeline(game).order).toEqual(['D', 'C', 'B', 'A'])
			// Arranging gives nothing away and decides nothing
			expect(s.buzz!.answer).toBeUndefined()
			expect(s.buzz!.done).toBe(false)
		})

		it('sending the right order scores without anyone judging', async () => {
			const { game, s } = await newGame(3)
			await play(game, 'linea')
			await game.command(1, { a: 'buzz' })
			await game.command(1, { a: 'order', labels: rightOrder(game) })
			await game.command(1, { a: 'send' })
			expect(s.buzz!.done).toBe(true)
			expect(s.buzz!.answer!.text).toBe(rightOrder(game).join(' · '))
			expect(points(game)).toEqual([0, 2, 0])
		})

		it('sending a wrong order costs a point and closes the item', async () => {
			const { game, s } = await newGame(3)
			await play(game, 'linea')
			await game.command(1, { a: 'buzz' })
			await game.command(1, { a: 'order', labels: [...rightOrder(game)].reverse() })
			await game.command(1, { a: 'send' })
			expect(s.buzz!.done).toBe(true)
			expect(s.buzz!.answer).toBeDefined()
			expect(points(game)).toEqual([0, -1, 0])
			await game.command(2, { a: 'buzz' })
			expect(s.buzz!.answering).toBe(1)
		})

		it.each([
			['someone other than the answerer', 2, ['D', 'C', 'B', 'A']],
			['the screen', SCREEN, ['D', 'C', 'B', 'A']],
			['a missing song', 1, ['D', 'C', 'B']],
			['a repeated song', 1, ['D', 'C', 'B', 'B']],
			['an unknown song', 1, ['D', 'C', 'B', 'E']],
		])('ignores an order from %s', async (_case, who, labels) => {
			const { game } = await newGame(3)
			await play(game, 'linea')
			await game.command(1, { a: 'buzz' })
			await game.command(who, { a: 'order', labels })
			expect(timeline(game).order).toEqual(['A', 'B', 'C', 'D'])
		})

		it('ignores orders before anyone buzzes and once the answer is out', async () => {
			const { game } = await newGame(3)
			await play(game, 'linea')
			await game.command(1, { a: 'order', labels: ['D', 'C', 'B', 'A'] })
			expect(timeline(game).order).toEqual(['A', 'B', 'C', 'D'])
			await game.command(1, { a: 'buzz' })
			await game.command(2, { a: 'show' })
			await game.command(1, { a: 'order', labels: ['D', 'C', 'B', 'A'] })
			await game.command(1, { a: 'send' })
			expect(timeline(game).order).toEqual(['A', 'B', 'C', 'D'])
			expect(points(game)).toEqual([0, 0, 0])
		})

		it.each([
			['someone other than the answerer', 2],
			['the screen', SCREEN],
		])('only the answerer can send (not %s)', async (_case, who) => {
			const { game, s } = await newGame(3)
			await play(game, 'linea')
			await game.command(1, { a: 'buzz' })
			await game.command(who, { a: 'send' })
			expect(s.buzz!.done).toBe(false)
			expect(points(game)).toEqual([0, 0, 0])
		})

		it('order and send do nothing in other buzzer minigames', async () => {
			const { game, s } = await newGame(3)
			await play(game, 'quiz')
			await game.command(1, { a: 'buzz' })
			await game.command(1, { a: 'send' })
			expect(s.buzz!.done).toBe(false)
			expect(s.buzz!.answer).toBeUndefined()
		})
	})

	it('línea de tiempo becomes a song clip when the songs have no years', async () => {
		const noYears: MusicSource = { ...demoMusic, tracks: async () => DEMO_TRACKS.map((t) => ({ ...t, year: undefined })), resolve: async (t) => t }
		const { game, s } = await newGame(3, noYears)
		await play(game, 'linea')
		expect(s.buzz!.stimulus.kind).toBe('audio')
	})

	it('quiz relámpago asks one question worth two points', async () => {
		const { game, s } = await newGame()
		await play(game, 'quiz')
		expect(s.buzz).toMatchObject({ steps: 1, value: 2, stimulus: { kind: 'question' } })
		await game.command(SCREEN, { a: 'more' })
		expect(s.buzz!.step).toBe(0)
	})
})

describe('acting minigames', () => {
	it('with four players makes two teams and each performs once', async () => {
		const { game, s } = await newGame(4)
		await play(game, 'tararea')
		const first = { ...s.act! }
		expect(first).toMatchObject({ mode: 'team', state: 'ready', kind: 'tararea' })
		expect(first.guessers).toHaveLength(1)
		expect(first.rivals).toHaveLength(2)
		expect(new Set([first.actor, ...first.guessers, ...first.rivals]).size).toBe(4)
		expect(first.secret).toEqual([secretAnswer(game).text, secretAnswer(game).detail])
		expect(s.mini!.items).toBe(2)
	})

	it('only the actor runs the performance, and a quick guess gives the whole team three points', async () => {
		const { game, clock, s } = await newGame(4)
		await play(game, 'mimica')
		const { actor, guessers, rivals } = s.act!
		await game.command(guessers[0], { a: 'start' })
		expect(s.act!.state).toBe('ready')
		await game.command(actor, { a: 'start' })
		expect(s.act).toMatchObject({ state: 'running', endsAt: clock.now() + ACT_MS })
		await clock.advance(10_000)
		await game.command(rivals[0], { a: 'got' })
		expect(s.act!.state).toBe('running')
		await game.command(actor, { a: 'got' })
		expect(s.act).toMatchObject({ state: 'done', answer: { text: secretAnswer(game).text } })
		expect(s.players[actor].points).toBe(ACT_POINTS.fast)
		expect(s.players[guessers[0]].points).toBe(ACT_POINTS.fast)
		expect(rivals.map((id) => s.players[id].points)).toEqual([0, 0])
	})

	it('a guess in the second half of the time is worth two', async () => {
		const { game, clock, s } = await newGame(4)
		await play(game, 'tararea')
		const { actor } = s.act!
		await game.command(actor, { a: 'start' })
		await clock.advance(ACT_MS / 2 + 1000)
		await game.command(actor, { a: 'got' })
		expect(s.players[actor].points).toBe(ACT_POINTS.slow)
	})

	it('when time runs out the other team gets one rebound guess', async () => {
		const { game, clock, s } = await newGame(4)
		await play(game, 'tararea')
		const { actor, guessers, rivals } = s.act!
		await game.command(actor, { a: 'start' })
		await clock.advance(ACT_MS)
		expect(s.act!.state).toBe('rebound')
		await game.command(actor, { a: 'got', by: guessers[0] }) // own team cannot take the rebound
		expect(s.act!.state).toBe('rebound')
		await game.command(actor, { a: 'got', by: rivals[1] })
		expect(s.act!.state).toBe('done')
		expect(s.players[rivals[1]].points).toBe(ACT_POINTS.rebound)
		expect(s.players[actor].points).toBe(0)
	})

	it('a rebound nobody takes ends the performance without points, and a finished one ignores its old clock', async () => {
		const { game, clock, s } = await newGame(4)
		await play(game, 'tararea')
		await game.command(s.act!.actor, { a: 'start' })
		await clock.advance(ACT_MS)
		await game.command(s.act!.actor, { a: 'nobody' })
		expect(s.act!.state).toBe('done')
		expect(points(game)).toEqual([0, 0, 0, 0])
		await game.command(SCREEN, { a: 'next' })
		await game.command(s.act!.actor, { a: 'start' })
		await game.command(s.act!.actor, { a: 'got' })
		await clock.advance(ACT_MS * 2)
		expect(s.act!.state).toBe('done')
	})

	it('dibuja el título is one against all: the artist and whoever guesses both score', async () => {
		const { game, clock, s } = await newGame(4)
		await play(game, 'dibuja')
		const { actor, guessers } = s.act!
		expect(s.act).toMatchObject({ mode: 'all', rivals: [] })
		expect(guessers).toHaveLength(3)
		await game.command(actor, { a: 'stroke', points: [1, 2], fresh: true }) // not started yet
		await game.command(actor, { a: 'start' })
		await game.command(actor, { a: 'stroke', points: [10, 10, 20, 20], fresh: true })
		await game.command(actor, { a: 'stroke', points: [30, 30], fresh: false })
		await game.command(guessers[0], { a: 'stroke', points: [99, 99], fresh: true })
		await game.command(actor, { a: 'stroke', points: [500, 500], fresh: true })
		expect(s.act!.strokes).toEqual([[10, 10, 20, 20, 30, 30], [500, 500]])
		await game.command(actor, { a: 'clear' })
		expect(s.act!.strokes).toEqual([])
		await game.command(actor, { a: 'got' }) // needs to say who guessed
		await game.command(actor, { a: 'got', by: actor })
		expect(s.act!.state).toBe('running')
		await clock.advance(5000)
		await game.command(actor, { a: 'got', by: guessers[1] })
		expect(s.players[actor].points).toBe(ACT_POINTS.fast)
		expect(s.players[guessers[1]].points).toBe(ACT_POINTS.fast)
		expect(s.players[guessers[0]].points).toBe(0)
	})

	it('one against all has no rebound when time runs out', async () => {
		const { game, clock, s } = await newGame(3)
		await play(game, 'mimica') // three players are too few for teams
		expect(s.act!.mode).toBe('all')
		await game.command(s.act!.actor, { a: 'start' })
		await clock.advance(ACT_MS)
		expect(s.act).toMatchObject({ state: 'done', answer: { text: secretAnswer(game).text } })
	})

	it('a player can hand over the spotlight once per game, within their own team', async () => {
		const { game, s } = await newGame(4)
		await play(game, 'tararea')
		const { actor, guessers } = s.act!
		await game.command(guessers[0], { a: 'pass' })
		expect(s.act!.actor).toBe(actor)
		await game.command(actor, { a: 'pass' })
		expect(s.act!.actor).toBe(guessers[0])
		expect(s.act!.guessers).toEqual([actor])
		expect(s.players[actor].passUsed).toBe(true)
		// the new actor passes it back, and then the first one has no pass left
		await game.command(guessers[0], { a: 'pass' })
		expect(s.act!.actor).toBe(actor)
		await game.command(actor, { a: 'pass' })
		expect(s.act!.actor).toBe(actor)
	})

	// Several seeds: with one, the teams can fall so that the bug stays hidden
	it.each([4, 5, 6, 8].flatMap((players) => [11, 1, 2, 3, 4, 5, 6, 7].map((seed) => [players, seed])))('nobody acts twice before everyone has acted once (%i players, seed %i)', async (players, seed) => {
		const { game, s } = await newGame(players, demoMusic, seed)
		const actors: number[] = []
		// Each acting round has two performances; play until everyone should have acted once
		for (let round = 0; round < Math.ceil(players / 2); round++) {
			await play(game, round % 2 ? 'mimica' : 'tararea')
			for (let item = 0; item < 2; item++) {
				actors.push(s.act!.actor)
				await game.command(s.act!.actor, { a: 'start' })
				await game.command(s.act!.actor, { a: 'got' })
				await game.command(SCREEN, { a: 'next' })
			}
		}
		const firstRound = actors.slice(0, players)
		expect(new Set(firstRound).size).toBe(players)
	})

	it('recítala gives the actor lines to read, or becomes humming when the song has no lyrics', async () => {
		const poem = Array.from({ length: 8 }, (_, i) => `Verso número ${i + 1} de una canción inventada`)
		const withLyrics = await newGame(4, { ...demoMusic, lyrics: async () => poem })
		await play(withLyrics.game, 'recitala')
		expect(withLyrics.s.act!.kind).toBe('recitala')
		expect(withLyrics.s.act!.secret).toEqual(poem.slice(0, 6))

		const mute: MusicSource = { ...demoMusic, lyrics: async () => null }
		const without = await newGame(4, mute)
		await play(without.game, 'recitala')
		expect(without.s.act).toMatchObject({ kind: 'tararea', secret: [secretAnswer(without.game).text, secretAnswer(without.game).detail] })
	})
})

describe('dice', () => {
	async function finishMini(game: Gira, scores: number[]) {
		await play(game, 'quiz')
		game.snap.players.forEach((p, i) => { p.points = scores[i] })
		;(game as any).endMini()
	}
	const range = (game: Gira, player: number) => { const roll = game.snap.dice!.find((r) => r.player === player)!; return [roll.min, roll.max] }

	it('the best of the minigame rolls a better die and the worst a shorter one', async () => {
		const { game } = await newGame(4)
		await finishMini(game, [5, 2, 2, -1])
		expect(range(game, 0)).toEqual([...DICE.best])
		expect(range(game, 1)).toEqual([...DICE.normal])
		expect(range(game, 2)).toEqual([...DICE.normal])
		expect(range(game, 3)).toEqual([...DICE.worst])
		expect(game.snap.dice!.map((r) => r.player)).toEqual([0, 1, 2, 3]) // ordered by result
	})

	it.each([
		['everyone tied rolls the normal die', [2, 2, 2], [DICE.normal, DICE.normal, DICE.normal]],
		['tied winners all roll the better die', [3, 3, 0], [DICE.best, DICE.best, DICE.worst]],
	])('%s', async (_name, scores, expected) => {
		const { game } = await newGame(3)
		await finishMini(game, scores)
		expect([0, 1, 2].map((id) => range(game, id))).toEqual(expected.map((d) => [...d]))
	})

	it('with two players nobody is punished with the short die', async () => {
		const { game } = await newGame(2)
		await finishMini(game, [3, 0])
		expect([range(game, 0), range(game, 1)]).toEqual([[...DICE.best], [...DICE.normal]])
	})

	it('each player rolls once within their range, and the board moves only when all have rolled', async () => {
		const { game, clock, s } = await newGame(3)
		await finishMini(game, [4, 1, 0])
		await game.command(0, { a: 'roll' })
		const first = s.dice!.find((r) => r.player === 0)!.value!
		await game.command(0, { a: 'roll' })
		expect(s.dice!.find((r) => r.player === 0)!.value).toBe(first)
		expect(first).toBeGreaterThanOrEqual(DICE.best[0])
		expect(first).toBeLessThanOrEqual(DICE.best[1])
		expect(s.phase).toBe('dice')
		await game.command(SCREEN, { a: 'rollAll' })
		expect(s.phase).toBe('move')
		expect(s.players.every((p) => p.pos === 0)).toBe(true) // moves are paced, one player at a time
		await clock.advance(10_000)
		expect(s.move!.done).toBe(true)
		expect(s.players.every((p) => p.pos > 0)).toBe(true)
		await game.command(SCREEN, { a: 'next' })
		expect([s.phase, s.round]).toEqual(['wheel', 2])
	})
})

describe('board squares', () => {
	const plain = (size: number): Square[] => Array.from({ length: size }, (_, i) => ({ kind: i === 0 ? 'start' : i === size - 1 ? 'goal' : 'neutral' }) as Square)

	/** Moves player 0 by `steps` on a custom board, with the other players placed by hand */
	async function land(square: Square, steps: number, positions: number[], size = 30) {
		const { game, clock, s } = await newGame(positions.length)
		s.board = plain(size)
		const target = positions[0] + steps
		if (target < size - 1) s.board[target] = square
		s.players.forEach((p, i) => { p.pos = positions[i] })
		s.phase = 'dice'
		s.dice = [{ player: 0, min: steps, max: steps, value: steps }]
		const moving = (game as any).move()
		await clock.advance(5000)
		await moving
		return { game, clock, s, pos: s.players.map((p) => p.pos), log: s.move!.log.map((line) => line.text) }
	}

	it.each([
		['a push moves you forward', { kind: 'forward', steps: 3 } as Square, [5, 12, 12], [13, 12, 12]],
		['a setback moves you back', { kind: 'back', steps: 2 } as Square, [5, 12, 12], [8, 12, 12]],
		['a shortcut jumps ahead', { kind: 'shortcut', steps: 4 } as Square, [5, 12, 12], [14, 12, 12]],
		['a swap trades places with the leader', { kind: 'swap' } as Square, [5, 20, 12], [20, 10, 12]],
		['a swap does nothing for whoever leads', { kind: 'swap' } as Square, [15, 12, 9], [20, 12, 9]],
		[`a steal takes ${STEAL_STEPS} squares from the leader`, { kind: 'steal' } as Square, [5, 20, 12], [10 + STEAL_STEPS, 20 - STEAL_STEPS, 12]],
		['a plain square gives the player in last place one extra step', { kind: 'neutral' } as Square, [5, 12, 12], [11, 12, 12]],
		['a plain square gives nothing to anyone else', { kind: 'neutral' } as Square, [12, 5, 12], [17, 5, 12]],
	])('%s', async (_name, square, positions, expected) => {
		expect((await land(square, 5, positions)).pos).toEqual(expected)
	})

	it('a steal with everyone else still at the start has nobody to rob', async () => {
		const { pos, log } = await land({ kind: 'steal' }, 5, [0, 0])
		expect(pos).toEqual([5, 0])
		expect(log.at(-1)).toBe('Casilla de robo, pero no hay a quién robar.')
	})

	it('a bis rolls an extra normal die', async () => {
		const { pos } = await land({ kind: 'bis' }, 5, [5, 12])
		expect(pos[0]).toBeGreaterThanOrEqual(10 + DICE.normal[0])
		expect(pos[0]).toBeLessThanOrEqual(10 + DICE.normal[1])
	})

	/** A random source that returns the given values in turn, then 0 */
	const sequence = (...values: number[]) => () => values.shift() ?? 0

	/** Lands player 0 on a surprise whose draw is forced by `randoms` */
	async function landOnSurprise(randoms: number[], positions: number[], size = 30) {
		const { game, clock, s } = await newGame(positions.length)
		;(game as any).deps.random = sequence(...randoms)
		s.board = plain(size)
		s.board[positions[0] + 5] = { kind: 'surprise' }
		s.players.forEach((p, i) => { p.pos = positions[i] })
		s.phase = 'dice'
		s.dice = [{ player: 0, min: 5, max: 5, value: 5 }]
		const moving = (game as any).move()
		await clock.advance(5000)
		await moving
		return { s, pos: s.players.map((p) => p.pos), log: s.move!.log.map((line) => line.text) }
	}

	// Player 0 is not last, lands on square 17 and the draw picks each effect in turn
	it.each([
		['a push', 0, [20, 20, 5], '¡Sorpresa! Era un empujón.'],
		['a setback', 1, [14, 20, 5], '¡Sorpresa! Era un pinchazo.'],
		['a shortcut', 2, [21, 20, 5], '¡Sorpresa! Era un atajo.'],
		['a bis', 3, [23, 20, 5], '¡Sorpresa! Era un bis.'],
		['a swap', 4, [20, 17, 5], '¡Sorpresa! Era un cambio de camerino.'],
		['a steal', 5, [19, 18, 5], '¡Sorpresa! Era un robo.'],
	] as const)('a surprise that turns out to be %s is revealed and applied', async (_name, index, expected, reveal) => {
		const { s, pos, log } = await landOnSurprise([(index + 0.5) / 6, 0.999, 0], [12, 20, 5])
		expect(log[1]).toBe(reveal)
		expect(pos).toEqual(expected)
		// The square keeps its secret for the next player
		expect(s.board[17]).toEqual({ kind: 'surprise' })
	})

	// Tied for last counts as last, as everywhere else in the game (e.g. everyone at the start)
	it.each([[[2, 12, 12]], [[2, 2, 12]], [[0, 0, 0]]])('a surprise never sets back the player in last place (positions %j)', async (positions) => {
		for (let k = 0; k < 20; k++) {
			const { pos, log } = await landOnSurprise([k / 20, 0.999, 0], positions)
			expect(log[1]).not.toBe('¡Sorpresa! Era un pinchazo.')
			expect(pos[0]).toBeGreaterThanOrEqual(positions[0] + 5)
		}
	})

	it('a surprise in the last stretch is never a shortcut', async () => {
		for (let k = 0; k < 20; k++) {
			const { log } = await landOnSurprise([k / 20, 0.999, 0], [20, 12, 12])
			expect(log[1]).not.toBe('¡Sorpresa! Era un atajo.')
		}
	})

	it('nobody moves past the goal', async () => {
		const { pos } = await land({ kind: 'neutral' }, 8, [25, 3], 30)
		expect(pos[0]).toBe(29)
	})
})

describe('the final encore', () => {
	/** Player 0 reaches the goal and the round is acknowledged */
	async function reachGoal() {
		const game = await newGame(3)
		const { s, clock } = game
		s.players[0].pos = s.board.length - 3
		s.phase = 'dice'
		s.dice = [{ player: 0, min: 6, max: 6, value: 6 }]
		const moving = (game.game as any).move()
		await clock.advance(5000)
		await moving
		await game.game.command(SCREEN, { a: 'next' })
		return game
	}

	it('whoever reaches the goal must name one last song, with no way to give up', async () => {
		const { game, s } = await reachGoal()
		expect(s.phase).toBe('buzz')
		expect(s.buzz).toMatchObject({ bis: 0, answering: 0, steps: 1, stimulus: { kind: 'audio', seconds: AUDIO_SECONDS[2] } })
		await game.command(SCREEN, { a: 'giveup' })
		await game.command(1, { a: 'buzz' })
		expect(s.buzz).toMatchObject({ done: false, answering: 0 })
	})

	it('passing the encore wins the game', async () => {
		const { game, s } = await reachGoal()
		await game.command(1, { a: 'show' })
		await game.command(1, { a: 'judge', ok: true })
		expect(s.winner).toBe(0)
		// The message names the venue this tour ends at, not a generic stadium
		expect(s.buzz!.msg).toContain(`llena ${venueOf(s.board).phrase}`)
		await game.command(SCREEN, { a: 'next' })
		expect([s.phase, s.winner]).toEqual(['end', 0])
	})

	it(`failing it sends the player back ${BIS_PENALTY} squares and the game goes on`, async () => {
		const { game, s } = await reachGoal()
		const goal = s.board.length - 1
		await game.command(1, { a: 'show' })
		await game.command(1, { a: 'judge', ok: false })
		expect(s.players[0].pos).toBe(goal - BIS_PENALTY)
		expect(s.winner).toBeUndefined()
		await game.command(SCREEN, { a: 'next' })
		expect([s.phase, s.round]).toEqual(['wheel', 2])
	})

	it('a new game after the end resets the board and the players', async () => {
		const { game, s } = await reachGoal()
		await game.command(1, { a: 'show' })
		await game.command(1, { a: 'judge', ok: true })
		await game.command(SCREEN, { a: 'next' })
		await game.start()
		expect([s.phase, s.round, s.winner]).toEqual(['wheel', 1, undefined])
		expect(s.players.every((p) => p.pos === 0)).toBe(true)
		game.backToLobby()
		expect(s.phase).toBe('lobby')
	})
})

describe('saving and restoring the game', () => {
	/** What a reload does to a save: it goes through JSON and comes back with fresh deps */
	function reload(game: Gira, seed = 99) {
		const clock = manualClock()
		const snapshots: GiraSnapshot[] = []
		const saved = JSON.parse(JSON.stringify(game.save()))
		const restored = Gira.restore({ music: demoMusic, sleep: clock.sleep, now: clock.now, random: seeded(seed), onChange: (s) => snapshots.push(s) }, saved)
		return { restored: restored!, clock, snapshots }
	}

	it('a línea de tiempo sent after a reload is still checked against the right order', async () => {
		const { game } = await newGame(3)
		await play(game, 'linea')
		await game.command(1, { a: 'buzz' })
		const right = secretAnswer(game).text.split(' · ')
		const { restored } = reload(game)
		await restored.command(1, { a: 'order', labels: right })
		await restored.command(1, { a: 'send' })
		expect(restored.snap.players.map((p) => p.points)).toEqual([0, 2, 0])
	})

	it('a restored game carries on where it was, with the answer still secret', async () => {
		const { game, s } = await newGame(3)
		await play(game, 'fragmento')
		await answer(game, 1, true)
		const { restored, snapshots } = reload(game)
		expect(snapshots).toHaveLength(0) // restoring announces nothing by itself
		expect(restored.snap.phase).toBe('buzz')
		expect(restored.snap.players.map((p) => p.points)).toEqual(s.players.map((p) => p.points))
		expect(restored.snap.mini).toEqual(s.mini)
		expect(restored.snap.board).toEqual(s.board)
		expect(secretAnswer(restored)).toEqual(secretAnswer(game))
		// Ahead of anything the pads saw, even if the page died before its last change was saved
		expect(restored.snap.v).toBeGreaterThan(s.v + 100)
		// It keeps playing: the next item comes up and is announced with a newer version
		await restored.command(SCREEN, { a: 'next' })
		expect(restored.snap.mini!.item).toBe(s.mini!.item + 1)
		expect(snapshots.at(-1)!.v).toBeGreaterThan(s.v)
	})

	it('two players who reached the goal still play their final encore after a reload', async () => {
		const { game, clock, s } = await newGame(3)
		s.board = Array.from({ length: 30 }, (_, i) => ({ kind: i === 0 ? 'start' : i === 29 ? 'goal' : 'neutral' }) as Square)
		s.players.forEach((p, i) => { p.pos = [27, 27, 0][i] })
		s.phase = 'dice'
		s.dice = [{ player: 0, min: 6, max: 6 }, { player: 1, min: 6, max: 6 }, { player: 2, min: 1, max: 1 }]
		await game.command(SCREEN, { a: 'rollAll' })
		await clock.advance(10_000)
		expect(s.move!.done).toBe(true)
		const { restored } = reload(game)
		await restored.command(SCREEN, { a: 'next' })
		expect(restored.snap.phase).toBe('buzz')
		expect([0, 1]).toContain(restored.snap.buzz!.bis)
		expect((restored as any).finishers).toHaveLength(1)
	})

	it('a reload while the next item is loading goes back to the item before, so nothing is skipped', async () => {
		let game!: Gira
		let capture = false
		let midStep: unknown
		const music: MusicSource = { ...demoMusic, resolve: async (track) => {
			if (capture && !midStep) midStep = JSON.parse(JSON.stringify(game.save()))
			return track
		} }
		;({ game } = await newGame(4, music))
		await play(game, 'tararea')
		const s = game.snap
		await game.command(s.act!.actor, { a: 'start' })
		await game.command(s.act!.actor, { a: 'got' })
		capture = true
		await game.command(SCREEN, { a: 'next' })
		const secondActor = s.act!.actor
		const restored = Gira.restore({ music: demoMusic, sleep: async () => {}, now: () => 0, random: seeded(5), onChange: () => {} }, midStep)!
		expect(restored.snap.mini!.item).toBe(1)
		expect(restored.snap.act!.state).toBe('done')
		await restored.command(SCREEN, { a: 'next' })
		expect(restored.snap.mini!.item).toBe(2)
		expect(restored.snap.act!.actor).toBe(secondActor)
	})

	it('remembers who has already duelled', async () => {
		const { game, s } = await newGame(4)
		await play(game, 'duelo')
		const { restored } = reload(game)
		for (const id of s.mini!.duel!) expect((restored as any).dueled.get(id)).toBe(1)
	})

	it('remembers who has already performed', async () => {
		const { game, s } = await newGame(4)
		await play(game, 'tararea')
		const first = s.act!.actor
		const { restored } = reload(game)
		expect((restored as any).acted.get(first)).toBe(1)
	})

	it('a performance that was running starts again from the beginning', async () => {
		const { game, s } = await newGame(3)
		await play(game, 'tararea')
		await game.command(s.act!.actor, { a: 'start' })
		const { restored } = reload(game)
		expect(restored.snap.act!.state).toBe('ready')
		expect(restored.snap.act!.endsAt).toBeUndefined()
		expect(restored.snap.act!.actor).toBe(s.act!.actor)
	})

	it('a reload in the middle of the moves replays them from the rolled dice, without moving anyone twice', async () => {
		const { game, clock, s } = await newGame(3)
		s.board = Array.from({ length: 30 }, (_, i) => ({ kind: i === 0 ? 'start' : i === 29 ? 'goal' : 'neutral' }) as Square)
		s.players.forEach((p, i) => { p.pos = [3, 6, 9][i] })
		s.phase = 'dice'
		s.dice = [{ player: 0, min: 4, max: 4 }, { player: 1, min: 2, max: 2 }, { player: 2, min: 1, max: 1 }]
		await game.command(SCREEN, { a: 'rollAll' })
		await clock.advance(2500) // only the first token has moved
		expect(s.players.map((p) => p.pos)).toEqual([8, 6, 9])
		const { restored, clock: after } = reload(game)
		expect(restored.snap.players.map((p) => p.pos)).toEqual([3, 6, 9])
		await after.advance(10_000)
		// Each lands on a plain square; whoever is last at that moment gets +1 (players 0, then 1)
		expect(restored.snap.players.map((p) => p.pos)).toEqual([8, 9, 10])
		expect(restored.snap.move!.done).toBe(true)
	})

	it.each(['lobby', 'loading'] as const)('a reload while in the %s goes back to the lobby with the same players', async (phase) => {
		const game = new Gira({ music: demoMusic, sleep: async () => {}, now: () => 0, random: seeded(2), onChange: () => {} }, 'TEST1')
		game.renamePlayer(0, 'Lola')
		game.snap.phase = phase
		const { restored } = reload(game)
		expect(restored.snap.phase).toBe('lobby')
		expect(restored.snap.players[0].name).toBe('Lola')
	})

	it('does not replay the effects that were showing', async () => {
		const { game } = await newGame(3)
		await play(game, 'fragmento')
		await answer(game, 1, true)
		;(game as any).pendingFx = []
		game.snap.fx = [{ id: 1, kind: 'score', player: 1, text: '+3' }]
		const { restored } = reload(game)
		expect(restored.snap.fx).toBeUndefined()
	})

	it.each([
		['nothing', null],
		['another kind of save', { format: 1, snap: { game: 'moviola' } }],
		['an older format', { format: 0, snap: { game: 'gira' } }],
		['a broken save', 'not a save'],
		['a save with its pieces missing', { format: 1, snap: { game: 'gira' } }],
	])('refuses %s', (_name, data) => {
		expect(Gira.restore({ music: demoMusic, sleep: async () => {}, now: () => 0, random: seeded(2), onChange: () => {} }, data)).toBeNull()
	})
})
