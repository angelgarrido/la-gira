// Start-up: the home screen and then either the host screen (creates the room and runs the
// engine) or a pad or viewer (joins a room and only draws what the host publishes).
import './style.css'
import { type AdminRoom, DEMO, LOCAL_ROOMS, type Session, adminAct, adminRooms, createRoom, joinRoom, roomIsClosed } from './api'
import { characterSvg } from './characters'
import { demoMusic } from './demo'
import { Gira, type SavedGira } from './engine'
import { CATEGORY_NAMES, realMusic } from './music'
import { padCommand } from './pads'
import { type Channel, openChannel } from './realtime'
import { playBlip, playClip } from './sound'
import { AdminAction, BoardLength, type GiraOptions, type GiraSnapshot, MusicProvider, type PadMessage, type RoomClosed, RoomNotice, RoomStatus } from './types'
import { createUi } from './ui'

const app = document.getElementById('app')!
const params = new URLSearchParams(location.search)
const OPTIONS_KEY = 'laGiraOptions'
const SAVE_KEY = 'laGiraSaved'
/** Room tokens last 12 hours; an older save could not reconnect to its room */
const SAVE_MAX_AGE_MS = 11 * 60 * 60 * 1000
const SAVE_DELAY_MS = 500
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
	const saved = loadGame()
	app.innerHTML = `<div class="home">
		<h1 class="brand big">La Gira</h1>
		<p class="muted">Minijuegos de música, un tablero, dados y un gran concierto final. Gana quien llene el estadio.</p>
		${saved ? `<div class="panel">
			<h2>Partida a medias</h2>
			<p class="muted">La pantalla se cerró o se recargó en mitad de la partida de la sala ${esc(saved.session.room)}. Los mandos siguen en la sala.</p>
			<button class="primary wide big" id="resume">Continuar la partida</button>
			<button class="wide" id="discard">Descartarla</button>
		</div>` : ''}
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
		<p class="muted"><a href="${withParams({ tv3d: '' })}">¿Tu tele puede con el 3D? Pruébalo</a></p>
		${note ? `<p class="muted">${note}</p>` : ''}
	</div>`
	document.getElementById('resume')?.addEventListener('click', () => void host(saved!.session, saved!))
	document.getElementById('discard')?.addEventListener('click', () => { clearGame(); home() })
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

async function host(session: Session, resume?: StoredGame) {
	let channel: Channel | null = null
	let ui: ReturnType<typeof createUi> | null = null
	let saveTimer: ReturnType<typeof setTimeout> | undefined
	const pads = new Map<string, { player: number | null; seen: number }>()
	const createdAt = resume?.createdAt ?? Date.now()

	// Saved a moment after the last change, not on every one: drawing sends many changes a second
	const saveNow = () => {
		clearTimeout(saveTimer)
		const { phase } = game.snap
		if (phase === 'lobby' || phase === 'end') clearGame()
		else storeGame({ session, createdAt, demo: DEMO, game: game.save() })
	}
	const scheduleSave = () => {
		clearTimeout(saveTimer)
		saveTimer = setTimeout(saveNow, SAVE_DELAY_MS)
	}
	const publish = (snapshot: GiraSnapshot) => {
		ui?.update(snapshot)
		channel?.publish(snapshot)
		if (snapshot.phase === 'lobby') saveOptions(snapshot.opts)
		scheduleSave()
	}
	const deps = {
		music: DEMO ? demoMusic : realMusic,
		sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
		now: () => Date.now(),
		random: Math.random,
		onChange: publish,
	}
	const restored = resume ? Gira.restore(deps, resume.game) : null
	if (resume && !restored) {
		clearGame()
		return showMessage('No se ha podido recuperar la partida', 'La partida guardada está incompleta o es de otra versión del juego. Crea una nueva.', { label: 'Volver', href: withParams({}) })
	}
	const game = restored ?? new Gira(deps, session.room)
	// After a resume the pads say hello within one hello period: until then keep the counts the save had,
	// or the screen would take over everyone's controls for a few seconds
	const keepPadsUntil = restored ? Date.now() + PAD_HELLO_MS + HEARTBEAT_MS : 0
	if (!restored) game.setOptions(loadOptions())
	if (DEMO) Object.assign(window, { gira: game }) // handy for poking around and for browser tests

	const countPads = () => {
		if (Date.now() < keepPadsUntil) return
		const counts: Record<number, number> = {}
		const now = Date.now()
		for (const [id, pad] of pads) {
			if (now - pad.seen > PAD_TIMEOUT_MS) pads.delete(id)
			else if (pad.player != null) counts[pad.player] = (counts[pad.player] ?? 0) + 1
		}
		game.setPads(counts)
	}

	let closing = false
	// The «closed» notice reaches the host on the commands topic, where any pad can publish too, so the
	// server has the last word. If it can't be asked, the game goes on: the authorizer still cuts the room off
	const onClosedNotice = async () => {
		if (closing) return
		closing = true
		const closed = await roomIsClosed(session.room).catch(() => false)
		closing = false
		if (!closed) return
		clearInterval(heartbeat)
		channel?.close()
		showMessage('Sala cerrada', `El administrador ha cerrado la sala ${session.room} y la partida ha terminado.`, { label: 'Volver', href: withParams({}) })
	}

	const onPadMessage = (message: PadMessage | RoomClosed) => {
		if (message?.t === RoomNotice.Closed) return void onClosedNotice()
		if (!message || typeof message.pad !== 'string') return
		pads.set(message.pad, { player: message.player, seen: Date.now() })
		if (message.t === 'hello') {
			countPads()
			channel?.publish(structuredClone(game.snap)) // a newcomer needs the state right away
		} else {
			const command = padCommand(message)
			if (command) void game.command(command.player, command.cmd)
		}
	}

	app.innerHTML = ''
	ui = createUi(app, { role: 'host', player: null, host: game, joinUrl: withParams({ sala: session.room }), categories: CATEGORIES, playClip, blip: playBlip, act: (player, cmd) => void game.command(player, cmd) })
	channel = openChannel(session, onPadMessage, (status) => ui?.setStatus(status))
	ui.update(structuredClone(game.snap))

	// The heartbeat repairs lost messages and keeps viewers up to date: they cannot ask for the state
	const heartbeat = setInterval(() => { countPads(); channel?.publish(structuredClone(game.snap)) }, HEARTBEAT_MS)
	// A reload right after a change would otherwise lose it before the delayed save runs
	addEventListener('pagehide', saveNow)
	addEventListener('beforeunload', (event) => { if (game.snap.phase !== 'lobby' && game.snap.phase !== 'end') event.preventDefault() })
}

// Saved options are plain text from storage: only known enum values get through
const isProvider = (value: unknown): value is MusicProvider => Object.values(MusicProvider).includes(value as MusicProvider)
const isLength = (value: unknown): value is BoardLength => Object.values(BoardLength).includes(value as BoardLength)

interface StoredGame {
	session: Session
	createdAt: number
	/** A demo game plays made-up songs: it only resumes in demo mode, and the other way round */
	demo: boolean
	game: SavedGira
}

/** The game the host screen was running before it closed or reloaded, if it can still go on */
function loadGame(): StoredGame | null {
	try {
		const stored = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as StoredGame | null
		if (!stored || stored.demo !== DEMO || typeof stored.session?.room !== 'string' || Date.now() - stored.createdAt > SAVE_MAX_AGE_MS) return null
		return stored
	} catch {
		return null
	}
}
function storeGame(stored: StoredGame) {
	try {
		localStorage.setItem(SAVE_KEY, JSON.stringify(stored))
	} catch {
		// without storage (or with it full) a reload simply loses the game, as before
	}
}
function clearGame() {
	try {
		localStorage.removeItem(SAVE_KEY)
	} catch {
		// nothing to clear
	}
}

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

	const channel = openChannel(session, (message: GiraSnapshot | RoomClosed) => {
		// Only the host and the admin's backend may publish on this topic, so the notice can be trusted
		if (message && 't' in message && message.t === RoomNotice.Closed) {
			channel.close()
			return showMessage('Sala cerrada', `El administrador ha cerrado la sala ${room}.`, { label: 'Volver', href: withParams({}) })
		}
		const snapshot = message as GiraSnapshot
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

// ── Admin (hidden page: /?admin) ────────────────────────────────────────────

const ADMIN_KEY = 'laGiraAdminKey'

function admin() {
	if (LOCAL_ROOMS) return showMessage('Administración', 'El panel de administración necesita el servidor desplegado.')
	const stored = sessionStorage.getItem(ADMIN_KEY) ?? ''
	app.innerHTML = `<div class="home"><h1 class="brand big">La Gira</h1>
		<form class="panel" id="adminForm">
			<h2>Administración</h2>
			<label>Clave de administración<input id="adminKey" type="password" autocomplete="off" value="${esc(stored)}"></label>
			<button class="primary wide">Ver salas</button>
			<p class="bad" id="adminError" hidden></p>
		</form>
		<div class="panel" id="adminRooms" hidden></div>
	</div>`
	const keyField = document.getElementById('adminKey') as HTMLInputElement
	const errorBox = document.getElementById('adminError')!
	const list = document.getElementById('adminRooms')!
	let armed = '' // closing and blocking need a second click on the same button

	const fail = (error: unknown) => {
		errorBox.textContent = error instanceof Error ? error.message : 'Algo ha fallado.'
		errorBox.hidden = false
	}
	const show = (rooms: AdminRoom[]) => {
		list.hidden = false
		const time = (seconds: number) => new Date(seconds * 1000).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
		const actions = (room: AdminRoom) => [
			room.status === RoomStatus.Open ? `<button class="ghost" data-admin="${AdminAction.Close}" data-room="${esc(room.code)}">Cerrar</button>` : '',
			`<button class="ghost" data-admin="${AdminAction.Block}" data-room="${esc(room.code)}">Bloquear código</button>`,
		].join('')
		const row = (room: AdminRoom) => `<tr><td><b>${esc(room.code)}</b></td><td>${time(room.createdAt)}</td><td>${room.status === RoomStatus.Closed ? 'Cerrada' : 'Abierta'}</td><td>${actions(room)}</td></tr>`
		list.innerHTML = rooms.length
			? `<h2>Salas (${rooms.length})</h2><table class="admin"><tr><th>Código</th><th>Creada</th><th>Estado</th><th></th></tr>${rooms.map(row).join('')}</table>`
			: '<h2>Salas</h2><p class="muted">No hay salas abiertas.</p>'
	}
	const load = async () => {
		errorBox.hidden = true
		try {
			const key = keyField.value.trim()
			show(await adminRooms(key))
			sessionStorage.setItem(ADMIN_KEY, key) // only in this tab, so a reload doesn't ask again
		} catch (error) {
			fail(error)
		}
	}
	document.getElementById('adminForm')!.addEventListener('submit', (event) => { event.preventDefault(); void load() })
	list.addEventListener('click', async (event) => {
		const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-admin]')
		if (!button) return
		const action = button.dataset.admin === AdminAction.Block ? AdminAction.Block : AdminAction.Close
		const room = button.dataset.room!
		if (armed !== `${action}:${room}`) {
			armed = `${action}:${room}`
			button.textContent = action === AdminAction.Block ? '¿Bloquear? Pulsa otra vez' : '¿Cerrar? Pulsa otra vez'
			return
		}
		armed = ''
		button.disabled = true
		try {
			await adminAct(keyField.value.trim(), room, action)
			await load()
		} catch (error) {
			fail(error)
		}
	})
	if (stored) void load()
}

const room = params.get('sala')?.trim().toUpperCase()
// The 3D test for TVs (#41): its own chunk, so phones never download three.js
if (params.has('tv3d')) void import('./tv3d/scene').then((tv) => tv.startTvTest(app))
else if (params.has('admin')) admin()
else if (room) void join(room)
else home()
