// La Gira's engine. Only the host screen runs it: it takes commands (from its own buttons or
// from the pads), changes the state and announces every change with a snapshot that all
// devices draw. It never touches the DOM or the network: everything comes in through `Deps`.
import { BOARD_SIZES, type Surprise, drawSurprise, generateBoard, shortcutFits, venueOf } from './board'
import { MINIS, MINI_IDS, playsInTeams } from './minis'
import { AVATARS, PLAYER_COLORS, freshAvatar, stageName } from './names'
import { TIMELINE_SONGS, gapLyrics, makeQuestion, pickTimeline, recitalLines } from './quiz'
import { type Answer, type DiceRoll, type Fx, type GiraCommand, type GiraOptions, type GiraSnapshot, type MiniId, MusicProvider, BoardLength, type MusicSource, type Player, SCREEN, type Square, type Tone, type Track } from './types'

export const MAX_PLAYERS = 8
export const MIN_PLAYERS = 2
export const BUZZ_ITEMS = 3
/** Points for a right answer at each reveal step of a buzzer minigame */
export const STEP_VALUES = [3, 2, 1]
export const SINGLE_STEP_VALUE = 2
export const WRONG_BUZZ = -1
export const AUDIO_SECONDS = [1, 3, 5]
export const ACT_MS = 60_000
export const ACT_POINTS = { fast: 3, slow: 2, rebound: 1 }
export const DICE = { best: [3, 8], normal: [1, 6], worst: [1, 4] } as const
/** Every this many rounds, the player in last place picks the minigame */
export const CHOOSER_EVERY = 3
export const STEAL_STEPS = 2
export const BIS_PENALTY = 3
/** How the log announces what a surprise square turned out to be */
const SURPRISE_REVEAL: Record<Surprise, string> = {
	forward: 'Era un empujón.',
	back: 'Era un pinchazo.',
	shortcut: 'Era un atajo.',
	bis: 'Era un bis.',
	swap: 'Era un cambio de camerino.',
	steal: 'Era un robo.',
}
// Long enough for the dice to be seen and for one token to hop to its square before the next one starts
const MOVE_PAUSE_MS = 2200
const MIN_TRACKS = 8
const LYRICS_TRIES = 4
/** Songs drawn at most while looking for four with different years */
const TIMELINE_TRIES = 10
const TIMELINE_LABELS = ['A', 'B', 'C', 'D']
const MAX_STROKE_NUMBERS = 8000
const PUZZLE_TILES = 16

export interface Deps {
	music: MusicSource
	sleep: (ms: number) => Promise<void>
	now: () => number
	random: () => number
	onChange: (snapshot: GiraSnapshot) => void
}

interface Performance {
	actor: number
	guessers: number[]
	rivals: number[]
	mode: 'team' | 'all'
}

export const defaultOptions = (): GiraOptions => ({ provider: MusicProvider.Deezer, category: 0, length: BoardLength.Medium })

/** Bump whenever `SavedGira` changes shape, so an older save is dropped instead of misread */
export const SAVE_FORMAT = 2
/** What a reloaded host screen needs to carry on: the snapshot plus the engine's private state */
export interface SavedGira {
	format: number
	snap: GiraSnapshot
	pool: Track[]
	deck: Track[]
	known: Track[]
	answer: Answer | null
	rightOrder: string[]
	plan: Performance[]
	acted: [number, number][]
	dueled: [number, number][]
	lastMini?: MiniId
	finishers: number[]
	fxId: number
}
/**
 * A restored game jumps its version and effect ids this far ahead: if the page died without a
 * last save, the pads may have seen newer ones, and they drop anything older than what they saw
 */
const RESTORE_JUMP = 10_000

export class Gira {
	readonly snap: GiraSnapshot
	private pool: Track[] = []
	private deck: Track[] = []
	/** Tracks already used this game, with their year: they feed the quiz comparisons */
	private known: Track[] = []
	/** The answer of the item in play; it enters the snapshot only when revealed */
	private answer: Answer | null = null
	/** Línea de tiempo: the labels oldest first, kept off the snapshot like the answer */
	private rightOrder: string[] = []
	private plan: Performance[] = []
	private acted = new Map<number, number>()
	private dueled = new Map<number, number>()
	private lastMini?: MiniId
	private finishers: number[] = []
	/** Bumped whenever the item in play changes, so a stale timer can tell it is stale */
	private epoch = 0
	private fxId = 0
	private pendingFx: Fx[] = []
	/** The whole state at the start of a step that waits (loading an item, moving the tokens) */
	private checkpoint: SavedGira | null = null

	constructor(private readonly deps: Deps, room: string, saved?: SavedGira) {
		if (saved) {
			this.snap = saved.snap
			this.load(saved)
			return
		}
		this.snap = { game: 'gira', v: 0, room, clock: 0, phase: 'lobby', opts: defaultOptions(), players: [], board: [], round: 0 }
		this.addPlayer()
		this.addPlayer()
	}

	// ── Saving and restoring (a reload of the host screen) ──────────────────────

	/**
	 * Everything a reload needs. A step half done (an item loading, tokens half moved) can't be
	 * resumed where it stopped, so a save taken during one goes back to the start of that step.
	 */
	save(): SavedGira {
		if (!this.checkpoint) return this.capture()
		const saved = structuredClone(this.checkpoint)
		Object.assign(saved, { fxId: this.fxId })
		saved.snap.v = this.snap.v
		return saved
	}

	private capture(): SavedGira {
		return structuredClone({
			format: SAVE_FORMAT, snap: this.snap, pool: this.pool, deck: this.deck, known: this.known, answer: this.answer, rightOrder: this.rightOrder,
			plan: this.plan, acted: [...this.acted], dueled: [...this.dueled], lastMini: this.lastMini, finishers: this.finishers, fxId: this.fxId,
		})
	}

	/** Runs a step that waits, keeping a checkpoint for saves taken while it runs (nested steps share it) */
	private async step(run: () => Promise<void>) {
		const outer = !this.checkpoint
		if (outer) this.checkpoint = this.capture()
		try {
			await run()
		} finally {
			if (outer) this.checkpoint = null
		}
	}

	/** A game from a save, or null when the data is not a save this version can read */
	static restore(deps: Deps, data: unknown): Gira | null {
		const saved = data as Partial<SavedGira> | null
		if (!saved || typeof saved !== 'object' || saved.format !== SAVE_FORMAT || saved.snap?.game !== 'gira') return null
		const lists = [saved.snap.players, saved.snap.board, saved.pool, saved.deck, saved.known, saved.rightOrder, saved.plan, saved.acted, saved.dueled, saved.finishers]
		if (!lists.every(Array.isArray) || typeof saved.snap.room !== 'string') return null
		return new Gira(deps, saved.snap.room, saved as SavedGira)
	}

	private load(saved: SavedGira) {
		this.pool = saved.pool
		this.deck = saved.deck
		this.known = saved.known
		this.answer = saved.answer
		this.rightOrder = saved.rightOrder
		this.plan = saved.plan
		this.acted = new Map(saved.acted)
		this.dueled = new Map(saved.dueled)
		this.lastMini = saved.lastMini
		this.finishers = saved.finishers
		this.fxId = saved.fxId + RESTORE_JUMP
		const s = this.snap
		s.v += RESTORE_JUMP
		s.fx = undefined // they were already shown before the reload
		// Whatever was waiting on a timer or a download before the reload starts again
		if (s.phase === 'loading') s.phase = 'lobby'
		if (s.act?.state === 'running') Object.assign(s.act, { state: 'ready', endsAt: undefined, strokes: [] })
		if (s.phase === 'dice' && s.dice?.length && s.dice.every((roll) => roll.value !== undefined)) void this.move()
	}

	// ── Lobby ───────────────────────────────────────────────────────────────────

	addPlayer() {
		const { players } = this.snap
		if (this.snap.phase !== 'lobby' || players.length >= MAX_PLAYERS) return
		players.push({
			id: players.length,
			name: stageName(players.map((p) => p.name), this.deps.random),
			color: PLAYER_COLORS[players.length % PLAYER_COLORS.length],
			avatar: freshAvatar(players.map((p) => p.avatar), this.deps.random),
			pos: 0, points: 0, pads: 0, passUsed: false,
		})
		this.emit()
	}

	removeLastPlayer() {
		if (this.snap.phase !== 'lobby' || this.snap.players.length <= MIN_PLAYERS) return
		this.snap.players.pop()
		this.emit()
	}

	renamePlayer(id: number, name: string) {
		const player = this.snap.players[id]
		if (!player || !name.trim()) return
		player.name = name.trim().slice(0, 24)
		this.emit()
	}

	cycleAvatar(id: number) {
		const player = this.snap.players[id]
		if (!player) return
		player.avatar = AVATARS[(AVATARS.indexOf(player.avatar) + 1) % AVATARS.length]
		this.emit()
	}

	setOptions(change: Partial<GiraOptions>) {
		if (this.snap.phase !== 'lobby') return
		Object.assign(this.snap.opts, change)
		this.emit()
	}

	/** Pads connected per player (the host works it out from the hellos it receives) */
	setPads(counts: Record<number, number>) {
		let changed = false
		for (const player of this.snap.players) {
			const pads = counts[player.id] ?? 0
			if (player.pads !== pads) { player.pads = pads; changed = true }
		}
		if (changed) this.emit()
	}

	async start() {
		const s = this.snap
		if (s.phase !== 'lobby' && s.phase !== 'end') return
		s.phase = 'loading'
		s.error = undefined
		this.emit()
		try {
			this.pool = await this.deps.music.tracks(s.opts.category, s.opts.provider)
			if (this.pool.length < MIN_TRACKS) throw new Error('Esa lista tiene muy pocas canciones para jugar.')
		} catch (error) {
			s.phase = 'lobby'
			return this.fail(error instanceof Error ? error.message : 'No se ha podido cargar la música.')
		}
		this.deck = []
		this.known = []
		this.acted.clear()
		this.dueled.clear()
		this.lastMini = undefined
		s.board = generateBoard(s.opts.length, this.deps.random)
		for (const player of s.players) Object.assign(player, { pos: 0, points: 0, passUsed: false })
		s.round = 0
		s.winner = undefined
		this.nextRound()
	}

	backToLobby() {
		this.epoch++
		Object.assign(this.snap, { phase: 'lobby', mini: undefined, buzz: undefined, act: undefined, dice: undefined, move: undefined, error: undefined })
		this.emit()
	}

	// ── Commands ────────────────────────────────────────────────────────────────

	/** A command from a player's pad or from the host screen (`SCREEN` when it belongs to nobody) */
	async command(playerId: number, cmd: GiraCommand): Promise<void> {
		const s = this.snap
		// The id comes from a phone: `players['constructor']` or `players['0']` would find something, so only integers count
		if (playerId !== SCREEN && (!Number.isInteger(playerId) || !s.players[playerId])) return
		if (s.phase === 'wheel') return this.onWheel(playerId, cmd)
		if (s.phase === 'buzz') return this.onBuzz(playerId, cmd)
		if (s.phase === 'act') return this.onAct(playerId, cmd)
		if (s.phase === 'dice') return this.onDice(playerId, cmd)
		if (s.phase === 'move' && cmd.a === 'next' && s.move?.done) return this.afterMove()
	}

	// ── Round ───────────────────────────────────────────────────────────────────

	private nextRound() {
		const s = this.snap
		s.round++
		Object.assign(s, { buzz: undefined, act: undefined, dice: undefined, move: undefined })
		const candidates = MINI_IDS.filter((id) => id !== this.lastMini)
		if (s.round % CHOOSER_EVERY === 0) {
			s.mini = { item: 0, items: 0, chooser: this.lastPlace().id, options: shuffle([...candidates], this.deps.random).slice(0, 3) }
		} else {
			s.mini = { id: this.pick(candidates), item: 0, items: 0 }
		}
		s.phase = 'wheel'
		this.emit()
	}

	private onWheel(playerId: number, cmd: GiraCommand) {
		const mini = this.snap.mini!
		if (cmd.a === 'pick' && !mini.id && playerId === mini.chooser && mini.options?.includes(cmd.id)) {
			mini.id = cmd.id
			return this.emit()
		}
		if (cmd.a === 'go' && mini.id) return this.startMini(mini.id)
	}

	private startMini(id: MiniId) {
		return this.step(() => this.runMini(id))
	}

	private async runMini(id: MiniId) {
		const s = this.snap
		this.lastMini = id
		for (const player of s.players) player.points = 0
		this.plan = MINIS[id].type === 'act' ? this.planPerformances(id) : []
		s.mini = { id, item: 0, items: MINIS[id].type === 'act' ? this.plan.length : BUZZ_ITEMS }
		if (id === 'duelo') {
			const ids = s.players.map((p) => p.id)
			const first = this.pickFairly(ids, this.dueled)
			s.mini.duel = [first, this.pickFairly(ids.filter((p) => p !== first), this.dueled)]
		}
		await this.nextItem()
	}

	private nextItem() {
		return this.step(() => this.runItem())
	}

	private async runItem() {
		const s = this.snap
		const mini = s.mini!
		this.epoch++
		if (mini.item >= mini.items) return this.endMini()
		mini.item++
		const id = mini.id!
		try {
			if (MINIS[id].type === 'buzz') await this.setupBuzz(id)
			else await this.setupAct(id, this.plan[mini.item - 1])
		} catch (error) {
			mini.item-- // the item never started: `retry` runs it again
			return this.fail(error instanceof Error ? error.message : 'No se ha podido cargar la canción.')
		}
		this.emit()
	}

	/** Tries again after a song failed to load in the middle of a minigame */
	async retry() {
		if (!this.snap.error || !this.snap.mini?.id) return
		this.snap.error = undefined
		await this.nextItem()
	}

	// ── Buzzer minigames ────────────────────────────────────────────────────────

	private async setupBuzz(id: MiniId, bis?: number) {
		const s = this.snap
		const track = await this.drawTrack()
		const cover = track.cover
		let buzz: Omit<NonNullable<GiraSnapshot['buzz']>, 'step' | 'done' | 'msg' | 'value'> & { value?: number }
		const lyric = id === 'letra' ? await this.lyricGap(track) : null
		const timeline = id === 'linea' ? await this.timeline(track) : null

		if (id === 'linea' && timeline) {
			const label = (song: Track) => TIMELINE_LABELS[timeline.shown.indexOf(song)]
			this.answer = {
				text: timeline.ordered.map(label).join(' · '),
				lines: timeline.ordered.map((song) => `${label(song)} · «${song.title}», ${song.artist} (${song.year})`),
			}
			this.rightOrder = timeline.ordered.map(label)
			const songs = timeline.shown.map((song) => ({ label: label(song), title: song.title, artist: song.artist, cover: song.cover }))
			const order = songs.map((song) => song.label)
			buzz = { prompt: 'De la más antigua a la más nueva', stimulus: { kind: 'timeline', songs, order }, steps: 1 }
		} else if (id === 'quiz') {
			const question = makeQuestion(track, this.known, this.deps.random)
			this.answer = { text: question.answer, cover, link: track.link }
			buzz = { prompt: 'Quiz relámpago', stimulus: { kind: 'question', text: question.text }, steps: 1 }
		} else if (id === 'letra' && lyric) {
			this.answer = { text: lyric.track.title, detail: lyric.track.artist, cover: lyric.track.cover, lines: lyric.full, link: lyric.track.link }
			buzz = { prompt: 'Decid la letra entera', stimulus: { kind: 'lyrics', lines: lyric.gapped }, steps: 1 }
		} else if (id === 'portada') {
			const showArtist = !!track.artistPicture && this.deps.random() < 0.4
			const url = showArtist ? track.artistPicture : cover
			this.answer = showArtist ? { text: track.artist, cover: url, link: track.link } : { text: track.album, detail: track.artist, cover: url, link: track.link }
			const tiles = shuffle(Array.from({ length: PUZZLE_TILES }, (_, i) => i), this.deps.random)
			buzz = {
				prompt: showArtist ? '¿Quién es?' : '¿De quién es este disco?',
				stimulus: { kind: 'image', url, mode: this.deps.random() < 0.5 ? 'blur' : 'puzzle', level: 0, tiles },
				steps: STEP_VALUES.length,
			}
		} else {
			// Fragmento relámpago, and the fallback when a song has no lyrics to play with
			this.answer = { text: track.title, detail: track.artist, cover, link: track.link }
			const single = bis !== undefined
			buzz = {
				prompt: '¿Qué canción es?',
				stimulus: { kind: 'audio', url: track.preview, seconds: single ? AUDIO_SECONDS[2] : AUDIO_SECONDS[0], play: 1 },
				steps: single ? 1 : STEP_VALUES.length,
			}
		}
		if (id === 'duelo') {
			const [a, b] = s.mini!.duel!.map((p) => s.players[p].name)
			buzz.prompt = `Duelo: ${a} contra ${b}. ¿Qué canción es?`
		}
		const value = buzz.steps === 1 ? SINGLE_STEP_VALUE : STEP_VALUES[0]
		s.phase = 'buzz'
		s.act = undefined
		s.buzz = { ...buzz, step: 0, value, done: false, msg: '', bis, answering: bis }
	}

	/** Four songs from different years, starting with `first` and drawing more as needed */
	private async timeline(first: Track) {
		const drawn = [first]
		for (let attempt = 0; attempt < TIMELINE_TRIES; attempt++) {
			const timeline = drawn.length >= TIMELINE_SONGS ? pickTimeline(drawn, this.deps.random) : null
			if (timeline) return timeline
			drawn.push(await this.drawTrack())
		}
		return null
	}

	/** A lyric with gaps from this track or, failing that, from one of the next few */
	private async lyricGap(first: Track) {
		let track = first
		for (let attempt = 0; attempt < LYRICS_TRIES; attempt++) {
			const lines = await this.deps.music.lyrics(track).catch(() => null)
			const gap = lines && gapLyrics(lines, this.deps.random)
			if (gap) return { track, ...gap }
			track = await this.drawTrack()
		}
		return null
	}

	private onBuzz(playerId: number, cmd: GiraCommand) {
		const s = this.snap
		const buzz = s.buzz!
		const open = !buzz.done && buzz.answering === undefined
		switch (cmd.a) {
			case 'buzz':
				if (!open || playerId === SCREEN) return
				// In a duel only the two rivals buzz (the final encore is never a duel)
				if (buzz.bis === undefined && s.mini?.duel && !s.mini.duel.includes(playerId)) return
				buzz.answering = playerId
				buzz.msg = `${s.players[playerId].name} responde en voz alta.`
				this.fx('stamp', playerId, '¡Lo sé!')
				return this.emit()
			case 'more':
				if (!open || buzz.step >= buzz.steps - 1) return
				buzz.step++
				buzz.value = STEP_VALUES[buzz.step]
				if (buzz.stimulus.kind === 'audio') Object.assign(buzz.stimulus, { seconds: AUDIO_SECONDS[buzz.step], play: buzz.stimulus.play + 1 })
				if (buzz.stimulus.kind === 'image') buzz.stimulus.level = buzz.step
				return this.emit()
			case 'again':
				if (buzz.done || buzz.stimulus.kind !== 'audio') return
				buzz.stimulus.play++
				return this.emit()
			case 'giveup':
				if (!open || buzz.bis !== undefined) return
				buzz.answer = this.answer!
				buzz.done = true
				buzz.msg = 'Nadie se la lleva.'
				return this.emit()
			case 'show':
				if (buzz.answering === undefined || buzz.answer) return
				buzz.answer = this.answer!
				return this.emit()
			case 'order':
				if (!this.mayArrange(playerId) || buzz.stimulus.kind !== 'timeline') return
				if (!isArrangement(cmd.labels, buzz.stimulus.songs.map((song) => song.label))) return
				buzz.stimulus.order = [...cmd.labels]
				return this.emit()
			case 'send':
				if (!this.mayArrange(playerId) || buzz.stimulus.kind !== 'timeline') return
				buzz.answer = this.answer!
				return this.judgeBuzz(buzz.stimulus.order.every((label, i) => label === this.rightOrder[i]))
			case 'judge':
				// Nobody marks their own answer
				if (!buzz.answer || buzz.done || buzz.answering === undefined || playerId === buzz.answering) return
				return this.judgeBuzz(cmd.ok)
			case 'next':
				if (!buzz.done) return
				if (buzz.bis === undefined) return this.nextItem()
				return s.winner !== undefined ? this.finish() : this.afterMove()
		}
	}

	/** Línea de tiempo: only whoever buzzed arranges the songs, and only until the answer is out */
	private mayArrange(playerId: number) {
		const buzz = this.snap.buzz!
		return !buzz.done && !buzz.answer && buzz.answering !== undefined && playerId === buzz.answering
	}

	private judgeBuzz(ok: boolean) {
		const s = this.snap
		const buzz = s.buzz!
		const player = s.players[buzz.answering!]
		buzz.done = true
		this.fx(ok ? 'correct' : 'wrong', player.id)
		if (buzz.bis !== undefined) {
			if (ok) {
				s.winner = player.id
				buzz.msg = `¡${player.name} supera el bis y llena ${venueOf(s.board).phrase}!`
			} else {
				player.pos = Math.max(0, player.pos - BIS_PENALTY)
				buzz.msg = `${player.name} falla el bis y retrocede ${BIS_PENALTY} casillas.`
			}
			return this.emit()
		}
		this.award(player, ok ? buzz.value : WRONG_BUZZ)
		buzz.msg = ok ? `${player.name} acierta: +${buzz.value}.` : `${player.name} falla: ${WRONG_BUZZ}. Nadie más puede responder.`
		this.emit()
	}

	// ── Acting minigames ────────────────────────────────────────────────────────

	/** Teams are made on the spot: two teams with one performance each, or one against all */
	private planPerformances(id: MiniId): Performance[] {
		const ids = shuffle(this.snap.players.map((p) => p.id), this.deps.random)
		// Performers are picked from everyone before the teams exist: picking inside random teams
		// could leave only players who already acted to choose from
		const first = this.pickActor(ids)
		const second = this.pickActor(ids.filter((p) => p !== first))
		if (playsInTeams(id, ids.length)) {
			const rest = ids.filter((p) => p !== first && p !== second)
			const half = Math.ceil(ids.length / 2) - 1
			const teams = [[first, ...rest.slice(0, half)], [second, ...rest.slice(half)]]
			return teams.map((team, i) => ({ actor: team[0], guessers: team.slice(1), rivals: teams[1 - i], mode: 'team' as const }))
		}
		return [first, second].map((actor) => ({ actor, guessers: ids.filter((p) => p !== actor), rivals: [], mode: 'all' as const }))
	}

	/** Random, but with memory: nobody acts twice before everyone has acted once */
	private pickActor(candidates: number[]): number {
		return this.pickFairly(candidates, this.acted)
	}

	/** Picks among those with the fewest turns in `turns`, and counts the turn */
	private pickFairly(candidates: number[], turns: Map<number, number>): number {
		const fewest = Math.min(...candidates.map((id) => turns.get(id) ?? 0))
		const chosen = this.pick(candidates.filter((id) => (turns.get(id) ?? 0) === fewest))
		turns.set(chosen, fewest + 1)
		return chosen
	}

	private async setupAct(id: MiniId, performance: Performance) {
		const s = this.snap
		const track = await this.drawTrack()
		this.answer = { text: track.title, detail: track.artist, cover: track.cover, link: track.link }
		let kind = id
		let secret = [track.title, track.artist]
		if (id === 'recitala') {
			const lines = await this.deps.music.lyrics(track).catch(() => null)
			const recital = lines && recitalLines(lines)
			if (recital) secret = recital
			else kind = 'tararea' // no lyrics for this song: it becomes a humming round
		}
		s.phase = 'act'
		s.buzz = undefined
		s.act = { kind, ...performance, state: 'ready', secret, strokes: [], msg: '' }
	}

	private onAct(playerId: number, cmd: GiraCommand) {
		const s = this.snap
		const act = s.act!
		if (cmd.a === 'next') return act.state === 'done' ? this.nextItem() : undefined
		if (playerId !== act.actor) return
		const actor = s.players[act.actor]
		switch (cmd.a) {
			case 'start': {
				if (act.state !== 'ready') return
				act.state = 'running'
				act.endsAt = this.deps.now() + ACT_MS
				const epoch = this.epoch
				void this.deps.sleep(ACT_MS).then(() => { if (this.epoch === epoch && this.snap.act?.state === 'running') this.timeUp() })
				return this.emit()
			}
			case 'pass':
				return act.state === 'ready' && !actor.passUsed ? this.passSpotlight() : undefined
			case 'stroke':
				if (act.state !== 'running' || act.kind !== 'dibuja') return
				return this.addStroke(cmd.points, cmd.fresh)
			case 'clear':
				if (act.state !== 'running' || act.kind !== 'dibuja') return
				act.strokes = []
				return this.emit()
			case 'got':
				if (act.state === 'running') return this.guessed(cmd.by)
				if (act.state === 'rebound' && cmd.by !== undefined && act.rivals.includes(cmd.by)) {
					this.award(s.players[cmd.by], ACT_POINTS.rebound)
					return this.endAct(`Rebote: ${s.players[cmd.by].name} lo adivina, +${ACT_POINTS.rebound}.`, 'correct', cmd.by)
				}
				return
			case 'nobody':
				return act.state === 'rebound' ? this.endAct('Nadie lo adivina.', 'wrong', act.actor) : undefined
		}
	}

	private guessed(by: number | undefined) {
		const s = this.snap
		const act = s.act!
		const actor = s.players[act.actor]
		const points = (act.endsAt ?? 0) - this.deps.now() > ACT_MS / 2 ? ACT_POINTS.fast : ACT_POINTS.slow
		if (act.mode === 'team') {
			for (const id of [act.actor, ...act.guessers]) this.award(s.players[id], points)
			return this.endAct(`¡Adivinado! El equipo de ${actor.name} suma ${points}.`, 'correct', act.actor)
		}
		if (by === undefined || !act.guessers.includes(by)) return
		this.award(actor, points)
		this.award(s.players[by], points)
		this.endAct(`¡${s.players[by].name} lo adivina! +${points} para él y para ${actor.name}.`, 'correct', by)
	}

	private timeUp() {
		const s = this.snap
		const act = s.act!
		if (act.mode === 'team' && act.rivals.length) {
			act.state = 'rebound'
			act.msg = 'Se acabó el tiempo. Rebote: el otro equipo tiene un intento.'
			this.fx('stamp', undefined, '¡Rebote!')
			return this.emit()
		}
		this.endAct('Se acabó el tiempo.', 'wrong', act.actor)
	}

	private endAct(msg: string, effect: 'correct' | 'wrong', player: number) {
		const act = this.snap.act!
		this.epoch++ // the clock of this performance no longer counts
		act.state = 'done'
		act.answer = this.answer!
		act.msg = msg
		this.fx(effect, player)
		this.emit()
	}

	/** Once per game a player may hand the spotlight to someone else in the same group */
	private passSpotlight() {
		const s = this.snap
		const act = s.act!
		const group = [act.actor, ...act.guessers]
		const others = group.filter((id) => id !== act.actor)
		if (!others.length) return
		s.players[act.actor].passUsed = true
		this.acted.set(act.actor, Math.max(0, (this.acted.get(act.actor) ?? 1) - 1))
		const actor = this.pickActor(others)
		act.actor = actor
		act.guessers = group.filter((id) => id !== actor)
		act.msg = `Cambio de foco: le toca a ${s.players[actor].name}.`
		this.emit()
	}

	private addStroke(points: number[], fresh: boolean) {
		const act = this.snap.act!
		const used = act.strokes.reduce((sum, stroke) => sum + stroke.length, 0)
		if (used + points.length > MAX_STROKE_NUMBERS || !points.every((n) => Number.isFinite(n))) return
		const last = act.strokes.at(-1)
		if (fresh || !last) act.strokes.push([...points])
		else last.push(...points)
		this.emit()
	}

	// ── Dice and board ──────────────────────────────────────────────────────────

	/** The minigame only decides the die: the best roll a better one, the worst a shorter one */
	private endMini() {
		const s = this.snap
		const ranked = [...s.players].sort((a, b) => b.points - a.points)
		const best = ranked[0].points
		const worst = ranked.at(-1)!.points
		const rangeFor = (player: Player) => {
			if (best === worst) return DICE.normal
			if (player.points === best) return DICE.best
			if (player.points === worst && s.players.length > 2) return DICE.worst
			return DICE.normal
		}
		s.dice = ranked.map((player): DiceRoll => ({ player: player.id, min: rangeFor(player)[0], max: rangeFor(player)[1] }))
		Object.assign(s, { phase: 'dice', buzz: undefined, act: undefined })
		this.emit()
	}

	private onDice(playerId: number, cmd: GiraCommand) {
		const dice = this.snap.dice!
		const pending = dice.filter((roll) => roll.value === undefined)
		const mine = cmd.a === 'roll' ? pending.filter((roll) => roll.player === playerId) : cmd.a === 'rollAll' ? pending : []
		if (!mine.length) return
		for (const roll of mine) roll.value = this.between(roll.min, roll.max)
		this.emit()
		// Not awaited: the moves are paced with pauses, and a command should not hang on them
		if (dice.every((roll) => roll.value !== undefined)) void this.move()
	}

	private move() {
		return this.step(() => this.runMove())
	}

	private async runMove() {
		const s = this.snap
		s.phase = 'move'
		s.move = { log: [], done: false }
		this.finishers = []
		this.emit()
		const epoch = this.epoch
		for (const roll of s.dice!) {
			await this.deps.sleep(MOVE_PAUSE_MS)
			if (this.epoch !== epoch || s.phase !== 'move') return
			this.movePlayer(s.players[roll.player], roll.value!)
			this.emit()
		}
		s.move.done = true
		this.emit()
	}

	private movePlayer(player: Player, steps: number) {
		const s = this.snap
		const wasLast = s.players.every((other) => other === player || other.pos > player.pos)
		// Tied for last counts too: a surprise never sets back anyone at the back of the tour
		const atBack = s.players.every((other) => other === player || other.pos >= player.pos)
		this.advance(player, steps)
		this.log(`${player.name} saca un ${steps} y llega a la casilla ${player.pos}.`)
		this.applySquare(player, s.board[player.pos], wasLast, atBack)
		if (player.pos >= s.board.length - 1 && !this.finishers.includes(player.id)) this.finishers.push(player.id)
	}

	/** Moves a player along the board, never before the start nor past the goal */
	private advance(player: Player, steps: number) {
		player.pos = Math.max(0, Math.min(this.snap.board.length - 1, player.pos + steps))
	}

	private log(text: string, tone: Tone = 'info') {
		this.snap.move!.log.push({ text, tone })
	}

	private applySquare(player: Player, square: Square, wasLast: boolean, atBack: boolean) {
		const advance = (n: number) => this.advance(player, n)
		const log = (text: string, tone?: Tone) => this.log(text, tone)
		const leader = this.leaderOtherThan(player)
		switch (square.kind) {
			case 'surprise': {
				// Drawn only now, so the effect is never in a snapshot before it happens
				const where = { isLast: atBack, shortcutFits: shortcutFits(player.pos, this.snap.board.length) }
				const effect = drawSurprise(this.deps.random, where)
				log(`¡Sorpresa! ${SURPRISE_REVEAL[effect.kind as Surprise]}`)
				// Shortcuts, bis, swaps and steals show their own stamp; pushes and setbacks have none
				if (effect.kind === 'forward' || effect.kind === 'back') this.fx('stamp', player.id, '¡Sorpresa!')
				this.applySquare(player, effect, wasLast, atBack)
				break
			}
			case 'forward':
				advance(square.steps!)
				log(`Empujón del público: +${square.steps}.`, 'good')
				break
			case 'back':
				advance(-square.steps!)
				log(`Pinchazo en la furgoneta: retrocede ${square.steps}.`, 'bad')
				break
			case 'shortcut':
				advance(square.steps!)
				log(`¡Atajo! Se salta ${square.steps} casillas.`, 'good')
				this.fx('stamp', player.id, '¡Atajo!')
				break
			case 'bis': {
				const extra = this.between(DICE.normal[0], DICE.normal[1])
				advance(extra)
				log(`¡Bis! Tira otra vez y saca un ${extra}.`, 'good')
				this.fx('stamp', player.id, '¡Bis!')
				break
			}
			case 'swap':
				if (leader.pos > player.pos) {
					;[player.pos, leader.pos] = [leader.pos, player.pos]
					log(`Cambio de camerino: se cambia el sitio con ${leader.name}.`, 'good')
					this.fx('stamp', player.id, '¡Cambio!')
				} else log('Cambio de camerino, pero ya va en cabeza.')
				break
			case 'steal':
				if (leader.pos > 0) {
					leader.pos = Math.max(0, leader.pos - STEAL_STEPS)
					advance(STEAL_STEPS)
					log(`¡Robo! Le quita ${STEAL_STEPS} casillas a ${leader.name}.`, 'good')
					this.fx('stamp', player.id, '¡Robo!')
				} else log('Casilla de robo, pero no hay a quién robar.')
				break
			case 'neutral':
				// Help for whoever is at the back
				if (wasLast) { advance(1); log('Ánimo para el último: +1.', 'good') }
				break
		}
	}

	/** After the board has moved: someone at the goal plays the final encore, or a new round starts */
	private afterMove() {
		return this.step(() => this.runAfterMove())
	}

	private async runAfterMove() {
		const s = this.snap
		const goal = s.board.length - 1
		// A failed encore sends its player back, so check who is still standing on the goal
		const next = this.finishers.find((id) => s.players[id].pos >= goal)
		this.finishers = this.finishers.filter((id) => id !== next)
		if (next === undefined) return this.nextRound()
		this.epoch++
		try {
			await this.setupBuzz('fragmento', next)
		} catch (error) {
			return this.fail(error instanceof Error ? error.message : 'No se ha podido cargar la canción.')
		}
		s.buzz!.prompt = `Bis final de ${s.players[next].name}: ¿qué canción es?`
		this.fx('stamp', next, '¡Bis final!')
		this.emit()
	}

	private finish() {
		Object.assign(this.snap, { phase: 'end', buzz: undefined, act: undefined, dice: undefined, move: undefined, mini: undefined })
		this.fx('end', this.snap.winner)
		this.emit()
	}

	// ── Helpers ─────────────────────────────────────────────────────────────────

	private async drawTrack(): Promise<Track> {
		if (!this.deck.length) this.deck = shuffle([...this.pool], this.deps.random)
		const track = this.deck.pop()!
		const fresh = await this.deps.music.resolve(track).catch(() => track)
		this.known.push(fresh)
		return fresh
	}

	private lastPlace(): Player {
		const lowest = Math.min(...this.snap.players.map((p) => p.pos))
		return this.pick(this.snap.players.filter((p) => p.pos === lowest))
	}

	/** The front-runner among everyone else: swaps and steals aim at them */
	private leaderOtherThan(player: Player): Player {
		return this.snap.players.filter((p) => p !== player).reduce((best, p) => (p.pos > best.pos ? p : best))
	}

	private pick<T>(items: T[]): T {
		return items[Math.floor(this.deps.random() * items.length)]
	}

	private between(min: number, max: number) {
		return min + Math.floor(this.deps.random() * (max - min + 1))
	}

	private award(player: Player, points: number) {
		player.points += points
		this.fx('score', player.id, points > 0 ? `+${points}` : String(points))
	}

	/** Effects pile up and travel together in the next snapshot */
	private fx(kind: Fx['kind'], player?: number, text?: string) {
		this.pendingFx.push({ id: ++this.fxId, kind, player, text })
	}

	private fail(message: string) {
		this.snap.error = message
		this.emit()
	}

	private emit() {
		this.snap.v++
		this.snap.clock = this.deps.now()
		if (this.pendingFx.length) this.snap.fx = this.pendingFx
		this.pendingFx = []
		this.deps.onChange(structuredClone(this.snap))
	}
}

function shuffle<T>(items: T[], random: () => number): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1))
		;[items[i], items[j]] = [items[j], items[i]]
	}
	return items
}

export { BOARD_SIZES }

/** The same labels, each once, in any order: what a pad may send as a timeline arrangement */
function isArrangement(labels: unknown, expected: string[]) {
	return Array.isArray(labels) && labels.length === expected.length && expected.every((label) => labels.includes(label))
}
