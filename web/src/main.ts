// Start-up: the home screen and then either the host screen (creates the room and runs the
// engine) or a pad or viewer (joins a room and only draws what the host publishes).
import './style.css'
import { DEMO, LOCAL_ROOMS, type Session, createRoom, joinRoom } from './api'
import { characterSvg } from './characters'
import { demoMusic } from './demo'
import { Gira } from './engine'
import { CATEGORY_NAMES, realMusic } from './music'
import { type Channel, openChannel } from './realtime'
import { playBlip, playClip } from './sound'
import { BoardLength, type GiraOptions, type GiraSnapshot, MusicProvider, type PadMessage } from './types'
import { createUi } from './ui'

const app = document.getElementById('app')!
const params = new URLSearchParams(location.search)
const OPTIONS_KEY = 'laGiraOptions'
const HEARTBEAT_MS = 4000
const PAD_HELLO_MS = 15000
const PAD_TIMEOUT_MS = 40000
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
// Demo mode has one made-up list and no provider to choose
const CATEGORIES: Partial<Record<MusicProvider, string[]>> = DEMO ? { [MusicProvider.Deezer]: ['Canciones de demostración'] } : CATEGORY_NAMES

function withParams(extra: Record<string, string>) {
	const next = new URLSearchParams(DEMO ? { demo: '' } : {})
	for (const [key, value] of Object.entries(extra)) next.set(key, value)
	return `${location.origin}${location.pathname}?${next}`.replace(/=(&|$)/g, '$1')
}

function showMessage(title: string, text: string, action?: { label: string; href: string }) {
	app.innerHTML = `<div class="home"><h1 class="brand big">La Gira</h1><div class="panel"><h2>${esc(title)}</h2><p>${esc(text)}</p>${action ? `<a href="${action.href}"><button class="primary wide">${esc(action.label)}</button></a>` : ''}</div></div>`
}

// ── Home ────────────────────────────────────────────────────────────────────

function home() {
	const note = DEMO ? 'Modo demostración: canciones inventadas y sin conexión. Abre el enlace de unirse en otra pestaña de este navegador.'
		: LOCAL_ROOMS ? 'Sin servidor: la música es real, pero los mandos solo funcionan en otras pestañas de este navegador.' : ''
	app.innerHTML = `<div class="home">
		<h1 class="brand big">La Gira</h1>
		<p class="muted">Minijuegos de música, un tablero, dados y un gran concierto final. Gana quien llene el estadio.</p>
		<div class="panel">
			<h2>Crear partida</h2>
			<p class="muted">Este dispositivo será la pantalla y por él sale el sonido: ponlo en la tele o donde lo oiga todo el mundo.</p>
			<button class="primary wide big" id="create">Crear partida</button>
			<p class="bad" id="createError" hidden></p>
		</div>
		<form class="panel" id="joinForm">
			<h2>Unirse a una partida</h2>
			<label>Código de sala<input id="code" type="text" autocomplete="off" autocapitalize="characters" maxlength="5" placeholder="BCDFG"></label>
			<button class="wide">Unirse</button>
		</form>
		${note ? `<p class="muted">${note}</p>` : ''}
	</div>`
	const create = document.getElementById('create') as HTMLButtonElement
	create.addEventListener('click', async () => {
		create.disabled = true
		try {
			await host(await createRoom())
		} catch (error) {
			const box = document.getElementById('createError')!
			box.textContent = error instanceof Error ? error.message : 'No se ha podido crear la partida.'
			box.hidden = false
			create.disabled = false
		}
	})
	document.getElementById('joinForm')!.addEventListener('submit', (event) => {
		event.preventDefault()
		const code = (document.getElementById('code') as HTMLInputElement).value.trim().toUpperCase()
		if (code) location.href = withParams({ sala: code })
	})
}

// ── Host screen ─────────────────────────────────────────────────────────────

async function host(session: Session) {
	let channel: Channel | null = null
	let ui: ReturnType<typeof createUi> | null = null
	const pads = new Map<string, { player: number | null; seen: number }>()

	const publish = (snapshot: GiraSnapshot) => {
		ui?.update(snapshot)
		channel?.publish(snapshot)
		if (snapshot.phase === 'lobby') saveOptions(snapshot.opts)
	}
	const game = new Gira({
		music: DEMO ? demoMusic : realMusic,
		sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
		now: () => Date.now(),
		random: Math.random,
		onChange: publish,
	}, session.room)
	game.setOptions(loadOptions())
	if (DEMO) Object.assign(window, { gira: game }) // handy for poking around and for browser tests

	const countPads = () => {
		const counts: Record<number, number> = {}
		const now = Date.now()
		for (const [id, pad] of pads) {
			if (now - pad.seen > PAD_TIMEOUT_MS) pads.delete(id)
			else if (pad.player != null) counts[pad.player] = (counts[pad.player] ?? 0) + 1
		}
		game.setPads(counts)
	}

	const onPadMessage = (message: PadMessage) => {
		if (!message || typeof message.pad !== 'string') return
		pads.set(message.pad, { player: message.player, seen: Date.now() })
		if (message.t === 'hello') {
			countPads()
			channel?.publish(structuredClone(game.snap)) // a newcomer needs the state right away
		} else if (message.t === 'cmd') {
			void game.command(message.player, message.cmd)
		}
	}

	app.innerHTML = ''
	ui = createUi(app, { role: 'host', player: null, host: game, joinUrl: withParams({ sala: session.room }), categories: CATEGORIES, playClip, blip: playBlip, act: (player, cmd) => void game.command(player, cmd) })
	channel = openChannel(session, onPadMessage, (status) => ui?.setStatus(status))
	ui.update(structuredClone(game.snap))

	// The heartbeat repairs lost messages and keeps viewers up to date: they cannot ask for the state
	setInterval(() => { countPads(); channel?.publish(structuredClone(game.snap)) }, HEARTBEAT_MS)
	addEventListener('beforeunload', (event) => { if (game.snap.phase !== 'lobby' && game.snap.phase !== 'end') event.preventDefault() })
}

// Saved options are plain text from storage: only known enum values get through
const isProvider = (value: unknown): value is MusicProvider => Object.values(MusicProvider).includes(value as MusicProvider)
const isLength = (value: unknown): value is BoardLength => Object.values(BoardLength).includes(value as BoardLength)

function loadOptions(): Partial<GiraOptions> {
	try {
		const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as Partial<GiraOptions>
		// A provider or category saved in another mode may not exist in this one
		const provider = isProvider(saved.provider) && CATEGORIES[saved.provider] ? saved.provider : MusicProvider.Deezer
		const length = isLength(saved.length) ? saved.length : BoardLength.Medium
		return { provider, length, category: Math.min(saved.category ?? 0, (CATEGORIES[provider]?.length ?? 1) - 1) }
	} catch {
		return {}
	}
}
function saveOptions(options: GiraOptions) {
	try {
		localStorage.setItem(OPTIONS_KEY, JSON.stringify(options))
	} catch {
		// without storage the options are simply not remembered
	}
}

// ── Pad and viewer ──────────────────────────────────────────────────────────

async function join(room: string) {
	showMessage(`Sala ${room}`, 'Conectando…')
	let session: Session
	try {
		session = await joinRoom(room)
	} catch (error) {
		return showMessage('No se ha podido entrar', error instanceof Error ? error.message : 'Revisa el código de sala.', { label: 'Volver', href: withParams({}) })
	}
	const padId = sessionStorage.getItem('laGiraPad') ?? Math.random().toString(36).slice(2, 12)
	sessionStorage.setItem('laGiraPad', padId)
	const playerKey = `laGiraPlayer:${room}`
	const stored = sessionStorage.getItem(playerKey)
	let choice: number | null | undefined = stored == null ? undefined : stored === 'viewer' ? null : Number(stored)
	let latest: GiraSnapshot | null = null
	let ui: ReturnType<typeof createUi> | null = null

	const hello = () => channel.publish({ t: 'hello', pad: padId, player: choice ?? null } satisfies PadMessage)

	function startUi() {
		app.innerHTML = ''
		const player = choice ?? null
		ui = createUi(app, {
			role: player == null ? 'viewer' : 'pad', player, categories: CATEGORIES,
			act: (id, cmd) => channel.publish({ t: 'cmd', pad: padId, player: id, cmd } satisfies PadMessage),
		})
		if (latest) ui.update(latest)
		hello()
	}

	function showPicker(snapshot: GiraSnapshot) {
		app.innerHTML = `<div class="home"><h1 class="brand big">La Gira</h1><div class="panel"><h2>Sala ${esc(room)}</h2><p>¿Quién eres?</p>
			<div class="teams-pick">${snapshot.players.map((p) => `<button class="team-pick" data-player="${p.id}" style="--c:${p.color}"><span class="token">${characterSvg(p.avatar, p.color, 'happy')}</span>${esc(p.name)}</button>`).join('')}
			<button data-player="viewer">Solo mirar (espectador)</button></div></div></div>`
	}

	app.addEventListener('click', (event) => {
		const button = (event.target as HTMLElement).closest<HTMLElement>('[data-player]')
		if (!button || ui) return
		choice = button.dataset.player === 'viewer' ? null : Number(button.dataset.player)
		sessionStorage.setItem(playerKey, choice == null ? 'viewer' : String(choice))
		startUi()
	})

	const channel = openChannel(session, (snapshot: GiraSnapshot) => {
		if (!snapshot || snapshot.room !== room) return
		latest = snapshot
		if (ui) return ui.update(snapshot)
		if (choice !== undefined && (choice === null || snapshot.players[choice])) return startUi()
		showPicker(snapshot)
	}, (status) => { ui?.setStatus(status); if (status === 'online') hello() })

	setInterval(hello, PAD_HELLO_MS)
	setTimeout(() => {
		if (!latest) showMessage('No encuentro esa sala', `Comprueba el código ${room} y que la pantalla tenga la partida abierta.`, { label: 'Volver', href: withParams({}) })
	}, 8000)
}

const room = params.get('sala')?.trim().toUpperCase()
if (room) void join(room)
else home()
