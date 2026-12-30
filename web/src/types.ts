// Contract for La Gira, the music party game. Same split as Moviola: the host screen runs the
// engine and publishes a `GiraSnapshot`; pads and viewers draw it and send `GiraCommand`s.

export type Role = 'host' | 'pad' | 'viewer'
export type Tone = 'good' | 'bad' | 'info'

export interface LogLine {
	text: string
	tone: Tone
}

/** One-off effect (confetti, a stamp, points flying up). Each client plays every id once. */
export interface Fx {
	id: number
	kind: 'correct' | 'wrong' | 'stamp' | 'score' | 'end'
	player?: number
	text?: string
}

export type MiniId = 'fragmento' | 'portada' | 'letra' | 'quiz' | 'linea' | 'duelo' | 'tararea' | 'mimica' | 'dibuja' | 'recitala'
export type GiraPhase = 'lobby' | 'loading' | 'wheel' | 'buzz' | 'act' | 'dice' | 'move' | 'end'
/** Board sizes the host can pick. The values travel in snapshots and saves, so they never change */
export enum BoardLength {
	Short = 'short',
	Medium = 'medium',
	Long = 'long',
}

export interface Track {
	id: number
	title: string
	artist: string
	album: string
	cover: string
	artistPicture: string
	/** Deezer preview links expire within minutes: always `resolve` a track right before using it */
	preview: string
	year?: number
	/** Where to buy or hear the whole song. It names the song, so it reaches the snapshot only in a reveal */
	link?: string
	provider?: MusicProvider
}

/** Where the real music comes from; the host picks it in the lobby. Values travel in snapshots and saves */
/** How a minigame is played: who competes with whom */
export enum PlayMode {
	/** Everyone for themselves: the first to buzz answers */
	Solo = 'solo',
	/** Two players face to face; the rest are the jury */
	Duel = 'duel',
	/** Two teams made on the spot, each with its own performer */
	Teams = 'teams',
	/** One performs and everyone else guesses; the performer and whoever guesses score */
	Together = 'together',
}

export enum MusicProvider {
	Deezer = 'deezer',
	ITunes = 'itunes',
}

/** Everything the engine needs from the outside world about music */
export interface MusicSource {
	tracks(category: number, provider: MusicProvider): Promise<Track[]>
	/** Fresh preview link and release year for a track about to be used */
	resolve(track: Track): Promise<Track>
	lyrics(track: Track): Promise<string[] | null>
}

export interface Player {
	id: number
	name: string
	color: string
	avatar: string
	/** Square index on the board */
	pos: number
	/** Points in the current minigame; they only decide which die each player rolls */
	points: number
	/** Pads connected as this player: with none, the host screen shows their controls */
	pads: number
	/** Each player may hand the spotlight to someone else once per game */
	passUsed: boolean
}

export type SquareKind = 'start' | 'neutral' | 'forward' | 'back' | 'shortcut' | 'swap' | 'steal' | 'bis' | 'surprise' | 'goal'
export interface Square {
	kind: SquareKind
	/** Never set on a surprise: its effect is drawn by the host when someone lands, so the board gives nothing away */
	steps?: number
	/** Goal square only: which famous venue this tour ends at (an index into `VENUES` in board.ts) */
	venue?: number
}

export type Stimulus =
	| { kind: 'audio'; url: string; seconds: number; play: number }
	| { kind: 'image'; url: string; mode: 'blur' | 'puzzle'; level: number; tiles: number[] }
	| { kind: 'lyrics'; lines: string[] }
	| { kind: 'question'; text: string }
	/**
	 * Línea de tiempo: songs to put in order, never with their year (that is the answer).
	 * `order` is the answerer's arrangement as labels, updated live while they drag.
	 */
	| { kind: 'timeline'; songs: { label: string; title: string; artist: string; cover: string }[]; order: string[] }

export interface Answer {
	text: string
	detail?: string
	cover?: string
	lines?: string[]
	/** Where to buy or hear the song: shown with the answer */
	link?: string
}

export interface GiraOptions {
	provider: MusicProvider
	category: number
	length: BoardLength
}

export interface DiceRoll {
	player: number
	min: number
	max: number
	value?: number
}

export interface GiraSnapshot {
	game: 'gira'
	v: number
	room: string
	/** Host clock at the last change, so other devices can show timers without trusting their own */
	clock: number
	phase: GiraPhase
	opts: GiraOptions
	error?: string
	players: Player[]
	board: Square[]
	round: number
	mini?: {
		id?: MiniId
		item: number
		items: number
		/** Every few rounds the player in last place picks the minigame among `options` */
		chooser?: number
		options?: MiniId[]
		/** Duelo: the two rivals, the only ones who may buzz */
		duel?: number[]
	}
	buzz?: {
		prompt: string
		stimulus: Stimulus
		step: number
		steps: number
		/** Points for answering right now */
		value: number
		answering?: number
		/** Shown only once someone checks the answer or everyone gives up */
		answer?: Answer
		done: boolean
		/** Set when this is the final encore a player must pass to win */
		bis?: number
		msg: string
	}
	act?: {
		kind: MiniId
		actor: number
		guessers: number[]
		rivals: number[]
		mode: 'team' | 'all'
		state: 'ready' | 'running' | 'rebound' | 'done'
		/**
		 * What the actor must perform. It travels in the public snapshot and only the actor's
		 * device shows it: fine among friends, not a security boundary.
		 */
		secret: string[]
		endsAt?: number
		/** Dibuja el título: strokes as flat x,y lists in a 0–1000 square */
		strokes: number[][]
		answer?: Answer
		msg: string
	}
	dice?: DiceRoll[]
	move?: { log: LogLine[]; done: boolean }
	winner?: number
	fx?: Fx[]
}

export type GiraCommand =
	| { a: 'pick'; id: MiniId }
	| { a: 'go' }
	| { a: 'buzz' }
	| { a: 'more' }
	| { a: 'again' }
	| { a: 'giveup' }
	| { a: 'show' }
	| { a: 'judge'; ok: boolean }
	/** Línea de tiempo: the answerer rearranges the songs (labels, oldest first) */
	| { a: 'order'; labels: string[] }
	/** Línea de tiempo: the answerer locks in their order and the screen checks it */
	| { a: 'send' }
	| { a: 'start' }
	| { a: 'pass' }
	| { a: 'got'; by?: number }
	| { a: 'nobody' }
	| { a: 'stroke'; points: number[]; fresh: boolean }
	| { a: 'clear' }
	| { a: 'roll' }
	| { a: 'rollAll' }
	| { a: 'next' }

/** Player id used by the host screen for actions that belong to nobody in particular */
export const SCREEN = -1

/** What travels from a pad to the host screen */
/** Same values as in functions/src/rooms.ts (web and functions share no code: keep both in sync) */
export enum RoomStatus {
	Open = 'open',
	Closed = 'closed',
}
export enum AdminAction {
	Close = 'close',
	Block = 'block',
}
/** What the admin's «close» sends to a room; same shape as in functions/src/notify.ts */
export enum RoomNotice {
	Closed = 'closed',
}
export interface RoomClosed {
	t: RoomNotice.Closed
}

export type PadMessage = { t: 'hello'; pad: string; player: number | null } | { t: 'cmd'; pad: string; player: number; cmd: GiraCommand }
