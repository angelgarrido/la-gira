// Draws a snapshot of La Gira. The same interface serves the host screen, the pads and the
// viewers: only the controls change, depending on which player this device plays for.
import qrcode from 'qrcode-generator'
import { IDLE_ACTS, type Mood, characterSvg, pickMood } from './characters'
import { venueOf } from './board'
import { type Gira, MAX_PLAYERS, MIN_PLAYERS } from './engine'
import { MOTION, confetti, replay } from './fx'
import { type Point, roadPath, routePoints, stopsPerRow, townSigns } from './route'
import { MINIS, PLAY_MODE_LABELS, playMode } from './minis'
import type { ChannelStatus } from './realtime'
import { type Answer, type Fx, type GiraCommand, type GiraSnapshot, MusicProvider, BoardLength, type Player, type Role, SCREEN, type Square, type Stimulus } from './types'

export interface UiContext {
	role: Role
	/** The player this pad plays for; null on the host screen and for a viewer */
	player: number | null
	act: (player: number, cmd: GiraCommand) => void
	/** Host screen only: lobby actions and retry */
	host?: Gira
	joinUrl?: string
	/** Music categories of each provider; with only one provider (demo mode) the picker is hidden */
	categories: Partial<Record<MusicProvider, string[]>>
	/** Plays a clip on this device (the host screen is the only one with sound) */
	playClip?: (url: string, seconds: number) => void
	/** Short board sounds, host screen only */
	blip?: (kind: 'hop' | 'land' | 'dice') => void
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const SKELETON = `
<header class="marquee" id="marquee"></header>
<div class="layout" id="layout">
	<section class="stage">
		<div class="screen" id="screen">
			<div class="board" id="board"><div class="road" id="road"></div><div class="squares" id="squares"></div><div class="tokens" id="tokens"></div><div class="tray" id="tray" hidden></div></div>
			<div class="show" id="show"></div>
			<div class="stamp" id="stamp" hidden></div>
		</div>
	</section>
	<aside class="side">
		<section class="seats" id="seats"></section>
		<section class="panel" id="controls"></section>
	</aside>
</div>
<section class="full" id="full" hidden></section>
<div class="floats" id="floats"></div>`

const icon = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`
/** Square icons, drawn in code like the characters so they look the same on every device */
const SQUARE_ICON: Record<Square['kind'], string> = {
	neutral: '',
	start: icon('<path d="M6 21V3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M6 4h12l-3 4 3 4H6z" fill="currentColor"/>'),
	// A tour van
	forward: icon('<path d="M2 8a2 2 0 0 1 2-2h10l5 4h1a2 2 0 0 1 2 2v4H2z" fill="currentColor"/><path d="M14.5 7.5v3h4z" fill="#0b0f18" opacity=".55"/><rect x="4.5" y="7.5" width="7.5" height="3" rx=".6" fill="#0b0f18" opacity=".55"/><circle cx="7" cy="17" r="2.4" fill="#0b0f18" stroke="currentColor" stroke-width="1.4"/><circle cx="17" cy="17" r="2.4" fill="#0b0f18" stroke="currentColor" stroke-width="1.4"/>'),
	// A flat tyre: squashed against the ground, with the air hissing out
	back: icon('<path d="M12 3a8 8 0 0 1 8 8c0 3.300-1.300 5.600-3.200 7H7.200C5.300 16.600 4 14.300 4 11a8 8 0 0 1 8-8z" fill="currentColor"/><circle cx="12" cy="10.500" r="3.900" fill="#eef2f7" opacity=".85"/><path d="M12 6.600v7.800M8.100 10.500h7.800M9.300 7.800l5.400 5.400M14.700 7.800l-5.400 5.400" stroke="currentColor" stroke-width="1.100"/><circle cx="12" cy="10.500" r="1.300" fill="currentColor"/><path d="M2 20.500h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M19.500 14.500l2.500-1M20 17l2.800.300" stroke="currentColor" stroke-width="1.400" stroke-linecap="round"/>'),
	// A plane
	shortcut: icon('<path d="M2.5 13.5 21 4.5l-4.5 15-4.2-5.2z" fill="currentColor"/><path d="M12.3 14.3 21 4.5 8.2 12.4z" fill="#0b0f18" opacity=".4"/><path d="m8.2 12.4.8 6 3.3-4.1" fill="currentColor" opacity=".8"/>'),
	swap: icon('<path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'),
	// A magnet
	steal: icon('<path d="M5 4h4.5v8a2.5 2.5 0 0 0 5 0V4H19v8a7 7 0 0 1-14 0z" fill="currentColor"/><path d="M5 4h4.5v3H5zM14.5 4H19v3h-4.5z" fill="#eef2f7"/>'),
	// A microphone
	bis: icon('<rect x="8.5" y="2.5" width="7" height="11" rx="3.5" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
	// A question mark: what it hides is only drawn when someone lands on it
	surprise: icon('<path d="M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3v1" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="19.2" r="1.6" fill="currentColor"/>'),
	// The stadium: a stage under a truss, with two floodlights
	goal: icon('<path d="M3 9.500h18" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/><path d="M4.500 9.500V20M19.500 9.500V20" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"/><path d="M2 20h20v2H2z" fill="currentColor"/><path d="M7 9.500l-1.500 6h4zM17 9.500l-1.500 6h4z" fill="currentColor" opacity=".45"/><path d="M12 11.300l1.250 2.500 2.750.400-2 1.950.470 2.750L12 17.600l-2.470 1.300.470-2.750-2-1.950 2.750-.400z" fill="currentColor"/><path d="M5.500 2.500l2.500 5M18.500 2.500l-2.500 5M12 2v5" stroke="currentColor" stroke-width="1.600" stroke-linecap="round"/>'),
}
const SQUARE_BADGE: Record<Square['kind'], (square: Square) => string> = {
	start: () => 'Salida', goal: () => 'Estadio', neutral: () => '',
	forward: (s) => `+${s.steps}`, back: (s) => `−${s.steps}`, shortcut: (s) => `+${s.steps}`, swap: () => 'Cambio', steal: () => 'Robo', bis: () => 'Bis', surprise: () => '?',
}
const HOP_MS = 230
/** A swap can send a token across the whole board: beyond this it glides instead of hopping */
const MAX_HOPS = 14
const DIE_TUMBLE_MS = 700
const TRAY_MS = 1700
/** How much of a hidden picture each hint step shows */
const BLUR_PX = [34, 17, 7]
const PUZZLE_OPEN = [3, 7, 11]
const DRAW_SIZE = 1000
const STROKE_SEND_MS = 160

export function createUi(root: HTMLElement, ctx: UiContext) {
	root.innerHTML = SKELETON
	root.classList.add(`role-${ctx.role}`)
	const $ = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
	let snap: GiraSnapshot | null = null
	let status: ChannelStatus = 'online'
	let lastFx = 0
	let lastPlay = ''
	/** Difference between the host clock and this device's, so timers agree everywhere */
	let clockOffset = 0
	const lastHtml = new Map<string, string>()
	/** Línea de tiempo: the song row being dragged on this device */
	let dragging: { row: HTMLElement; list: HTMLElement; player: number } | null = null
	const flashes = new Map<number, { mood: Mood; until: number }>()
	const FLASH_MS = 2600

	/** Touches the DOM only when the HTML changes, so focus, canvases and animations survive */
	function setHtml(id: string, html: string) {
		if (lastHtml.get(id) === html) return false
		// Repainting would drop the card under the finger: catch up when it is let go
		if (id === 'controls' && dragging) return false
		const target = $(id)
		const typing = target.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.dataset.keep === '1'
		if (typing) return false // repainted when the field loses focus
		lastHtml.set(id, html)
		target.innerHTML = html
		return true
	}

	/** May this device act for that player? The host screen acts for players without a pad. */
	const mine = (player: Player) => (ctx.role === 'pad' ? ctx.player === player.id : ctx.role === 'host' ? player.pads === 0 : false)
	/** Who signs the actions that belong to nobody in particular */
	const sender = () => (ctx.role === 'host' ? SCREEN : (ctx.player ?? SCREEN))
	const canAct = ctx.role !== 'viewer'
	const chr = (player: Player, mood: Mood) => characterSvg(player.avatar, player.color, mood)
	const named = (player: Player) => `<b style="color:${player.color}">${esc(player.name)}</b>`
	const button = (act: string, label: string, player: number, cls = 'ghost', extra = '') => `<button class="${cls}" data-act="${act}" data-player="${player}" ${extra}>${label}</button>`

	// ── Moods ───────────────────────────────────────────────────────────────────

	function moodOf(player: Player, s: GiraSnapshot): Mood {
		const flash = flashes.get(player.id)
		if (flash && flash.until > Date.now()) return flash.mood
		const seed = s.round * 7 + player.id * 3 + (s.mini?.item ?? 0)
		if (s.phase === 'lobby') return pickMood('lobby', player.id)
		if (s.phase === 'end') return pickMood(player.id === s.winner ? 'winner' : 'loser', player.id)
		if (s.phase === 'buzz' && s.buzz) return s.buzz.answering === player.id ? pickMood('nervous', seed) : pickMood('thinking', seed)
		if (s.phase === 'act' && s.act) {
			if (s.act.actor === player.id) return s.act.state === 'running' ? pickMood('nervous', seed) : pickMood('eager', seed)
			return s.act.guessers.includes(player.id) ? pickMood('thinking', seed) : pickMood('plotting', seed)
		}
		if (s.phase === 'dice') return pickMood('eager', seed)
		if (s.phase === 'wheel' && s.mini?.chooser === player.id) return pickMood('thinking', seed)
		return pickMood('waiting', seed)
	}

	function flash(playerId: number, mood: Mood) {
		flashes.set(playerId, { mood, until: Date.now() + FLASH_MS })
		setTimeout(() => snap && renderSeats(snap), FLASH_MS + 60)
	}

	// ── Marquee ─────────────────────────────────────────────────────────────────

	function headline(s: GiraSnapshot): { kicker: string; who?: Player; text?: string } {
		const mini = s.mini?.id ? MINIS[s.mini.id].name : ''
		if (s.phase === 'buzz' && s.buzz) {
			if (s.buzz.answering !== undefined) return { kicker: s.buzz.bis !== undefined ? 'Bis final de' : 'Responde', who: s.players[s.buzz.answering] }
			return { kicker: `Canción ${s.mini?.item} de ${s.mini?.items}`, text: mini }
		}
		if (s.phase === 'act' && s.act) return { kicker: MINIS[s.act.kind].name, who: s.players[s.act.actor] }
		if (s.phase === 'wheel') return s.mini?.chooser !== undefined && !s.mini.id ? { kicker: 'Elige prueba', who: s.players[s.mini.chooser] } : { kicker: `Ronda ${s.round}`, text: mini }
		if (s.phase === 'dice') return { kicker: `Ronda ${s.round}`, text: 'A tirar los dados' }
		if (s.phase === 'move') return { kicker: `Ronda ${s.round}`, text: 'La gira avanza' }
		return { kicker: '', text: '' }
	}

	/** Who competes with whom in the minigame being played; the encore is not a minigame */
	function modeBadge(s: GiraSnapshot) {
		if (!s.mini?.id || s.buzz?.bis !== undefined) return ''
		const mode = playMode(s.mini.id, s.players.length)
		return `<span class="mode mode-${mode}">${esc(PLAY_MODE_LABELS[mode])}</span>`
	}

	function renderMarquee(s: GiraSnapshot) {
		const inGame = s.phase !== 'lobby' && s.phase !== 'end'
		const head = inGame ? headline(s) : { kicker: '' }
		const me = ctx.role === 'pad' && ctx.player != null ? s.players[ctx.player] : null
		const who = head.who ? `<span class="who" style="--c:${head.who.color}"><span class="ava">${chr(head.who, moodOf(head.who, s))}</span>${esc(head.who.name)}</span>` : head.text ? `<span class="who plain">${esc(head.text)}</span>` : ''
		setHtml('marquee', `
			<div class="brand">La Gira</div>
			<div class="turn"><span class="kicker">${esc(head.kicker)}</span>${who}${inGame ? modeBadge(s) : ''}</div>
			<div class="meta">
				${me ? `<span class="me" style="--c:${me.color}">${esc(me.name)}</span>` : ''}
				<span>Sala <b>${esc(s.room)}</b></span>
				<span class="dot ${status}" title="${status === 'online' ? 'Conectado' : 'Sin conexión'}"></span>
				${ctx.role === 'host' && 'requestFullscreen' in document.documentElement ? '<button class="ghost small" data-ui="fullscreen">Pantalla completa</button>' : ''}
			</div>`)
	}

	// ── Board ───────────────────────────────────────────────────────────────────

	/** Squares snake across the screen: left to right, then right to left on the next row */
	/** Where each token is drawn right now. It trails `player.pos` while the token hops along the road */
	const shownPos = new Map<number, number>()
	let boardKey = ''
	let points: Point[] = []

	function renderBoard(s: GiraSnapshot) {
		const kinds = s.board.map((square) => square.kind)
		const key = s.board.map((square) => `${square.kind}${square.steps ?? ''}`).join()
		if (key !== boardKey) {
			boardKey = key
			points = routePoints(s.board.length)
			const d = roadPath(points, stopsPerRow(s.board.length))
			$('road').innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="road-edge" d="${d}"/><path class="road-bed" d="${d}"/><path class="road-line" d="${d}"/></svg>`
			const signs = townSigns(kinds)
			$('squares').innerHTML = s.board.map((square, i) => {
				const badge = square.kind === 'goal' ? esc(venueOf(s.board).name) : SQUARE_BADGE[square.kind](square)
				const town = signs.get(i)
				return `<div class="stop stop-${square.kind}" data-stop="${i}" style="left:${points[i].x}%;top:${points[i].y}%">${SQUARE_ICON[square.kind]}${badge ? `<b>${badge}</b>` : `<small>${i}</small>`}${town ? `<em>${esc(town)}</em>` : ''}</div>`
			}).join('')
			shownPos.clear()
		}

		const layer = $('tokens')
		for (const player of s.players) {
			let token = layer.querySelector<HTMLElement>(`[data-token="${player.id}"]`)
			if (!token) {
				token = document.createElement('div')
				token.className = 'tok'
				token.dataset.token = String(player.id)
				token.innerHTML = '<div class="tok-in"></div>'
				layer.append(token)
			}
			const html = chr(player, moodOf(player, s))
			if (token.dataset.html !== html) { token.dataset.html = html; token.firstElementChild!.innerHTML = html }
			// A token seen for the first time (a pad joining mid-game) appears in place; so does one sent far away
			const shown = shownPos.get(player.id)
			if (shown === undefined || Math.abs(player.pos - shown) > MAX_HOPS) shownPos.set(player.id, player.pos)
		}
		layer.querySelectorAll<HTMLElement>('[data-token]').forEach((token) => {
			if (!s.players[Number(token.dataset.token)]) { shownPos.delete(Number(token.dataset.token)); token.remove() }
		})
		placeTokens()
		renderTray(s)
	}

	function placeTokens() {
		const crowd = new Map<number, number>()
		for (const [id, pos] of shownPos) {
			const token = root.querySelector<HTMLElement>(`[data-token="${id}"]`)
			const point = points[pos]
			if (!token || !point) continue
			// Players sharing a stop fan out a little so every token stays visible
			const shared = crowd.get(pos) ?? 0
			crowd.set(pos, shared + 1)
			token.style.left = `${point.x + (shared % 2 ? 1 : -1) * Math.ceil(shared / 2) * 2.4}%`
			token.style.top = `${point.y - Math.floor(shared / 2) * 2}%`
			token.style.zIndex = String(10 + Math.round(point.y) + shared)
		}
	}

	/** Moves every trailing token one stop towards its square, with a hop */
	function hopTokens() {
		if (!snap) return
		const visible = !$('board').hidden
		let hopped = false
		let landed = false
		for (const player of snap.players) {
			const shown = shownPos.get(player.id)
			if (shown === undefined || shown === player.pos) continue
			const next = shown + Math.sign(player.pos - shown)
			shownPos.set(player.id, next)
			hopped = true
			const inner = root.querySelector<HTMLElement>(`[data-token="${player.id}"] .tok-in`)
			if (inner) { inner.classList.remove('hopping'); void inner.offsetWidth; inner.classList.add('hopping') }
			if (next === player.pos) {
				landed = true
				const stop = root.querySelector<HTMLElement>(`[data-stop="${next}"]`)
				if (stop) { stop.classList.remove('hit'); void stop.offsetWidth; stop.classList.add('hit') }
			}
		}
		if (!hopped) return
		placeTokens()
		if (visible) ctx.blip?.(landed ? 'land' : 'hop')
	}
	setInterval(hopTokens, HOP_MS)

	// ── The dice tray: every new roll tumbles in big over the board ────────────

	let trayRound = -1
	const trayShown = new Set<number>()
	let trayTimer = 0

	function renderTray(s: GiraSnapshot) {
		if (s.phase !== 'dice' && s.phase !== 'move') { trayShown.clear(); trayRound = -1; $('tray').hidden = true; return }
		if (s.round !== trayRound) { trayRound = s.round; trayShown.clear(); $('tray').innerHTML = '' }
		const fresh = (s.dice ?? []).filter((roll) => roll.value !== undefined && !trayShown.has(roll.player))
		if (!fresh.length) return
		const tray = $('tray')
		if (tray.hidden) tray.innerHTML = ''
		tray.hidden = false
		for (const roll of fresh) {
			trayShown.add(roll.player)
			const player = s.players[roll.player]
			const die = document.createElement('div')
			die.className = 'bigdie tumbling'
			die.style.setProperty('--c', player.color)
			die.innerHTML = `<b></b><small>${esc(player.name)}</small>`
			tray.append(die)
			tumble(die.firstElementChild as HTMLElement, roll.min, roll.max, roll.value!, () => die.classList.replace('tumbling', 'set'))
		}
		ctx.blip?.('dice')
		clearTimeout(trayTimer)
		trayTimer = window.setTimeout(() => { tray.hidden = true }, TRAY_MS)
	}

	/** Flickers through the faces the die could show before settling on the real one */
	function tumble(face: HTMLElement, min: number, max: number, value: number, done: () => void) {
		const started = Date.now()
		const timer = setInterval(() => {
			if (Date.now() - started >= DIE_TUMBLE_MS) {
				clearInterval(timer)
				face.textContent = String(value)
				return done()
			}
			face.textContent = String(min + Math.floor(Math.random() * (max - min + 1)))
		}, 70)
	}

	// ── Stage: what everyone looks at during a minigame ─────────────────────────

	function answerHtml(answer: Answer) {
		return `<div class="answer-card">${answer.cover ? `<img alt="" src="${esc(answer.cover)}">` : ''}<div><p class="answer">${esc(answer.text)}</p>${answer.detail ? `<p class="muted">${esc(answer.detail)}</p>` : ''}${(answer.lines ?? []).map((line) => `<p>${esc(line)}</p>`).join('')}${buyLink(answer.link)}</div></div>`
	}

	/** Where to buy or hear the song. iTunes previews may only be shown to promote the song, with its credit */
	function buyLink(link?: string) {
		if (!link) return ''
		const apple = new URL(link).hostname.endsWith('apple.com')
		const label = apple ? 'Comprar o escuchar en Apple Music' : 'Escuchar en Deezer'
		const credit = apple ? '<small class="muted">Fragmento cortesía de iTunes</small>' : ''
		return `<p class="buy"><a href="${esc(link)}" target="_blank" rel="noopener"><button class="ghost">${label}</button></a>${credit}</p>`
	}

	function categoriesOf(provider: MusicProvider): string[] {
		return ctx.categories[provider] ?? Object.values(ctx.categories)[0] ?? []
	}

	function buzzStage(s: GiraSnapshot) {
		const buzz = s.buzz!
		const stim = buzz.stimulus
		let body = ''
		if (stim.kind === 'audio') {
			body = `<div class="vinyl${buzz.done ? '' : ' spin'}"><i></i></div><div class="pills">${[1, 3, 5].map((n) => `<span class="${stim.seconds >= n ? 'on' : ''}">${n} s</span>`).join('')}</div>`
		} else if (stim.kind === 'image') {
			const revealed = !!buzz.answer
			const open = revealed ? stim.tiles.length : PUZZLE_OPEN[stim.level]
			const hidden = new Set(stim.tiles.slice(open))
			const tiles = stim.mode === 'puzzle' ? `<div class="tiles">${stim.tiles.map((_, i) => `<i class="${hidden.has(i) ? '' : 'open'}"></i>`).join('')}</div>` : ''
			const blur = stim.mode === 'blur' && !revealed ? `filter:blur(${BLUR_PX[stim.level]}px)` : ''
			body = `<div class="pic"><img alt="" src="${esc(stim.url)}" style="${blur}">${tiles}</div>`
		} else if (stim.kind === 'lyrics') {
			body = `<div class="lyrics">${stim.lines.map((line) => `<p>${esc(line)}</p>`).join('')}</div>`
		} else if (stim.kind === 'timeline') {
			// In the answerer's order, live while they drag on their phone
			const cards = arranged(stim).map((song) => `<div class="song"><b>${esc(song.label)}</b>${song.cover ? `<img alt="" src="${esc(song.cover)}">` : ''}<p>${esc(song.title)}</p><small>${esc(song.artist)}</small></div>`)
			body = `<div class="timeline">${cards.join('')}</div><p class="arrow muted">Más antigua → más nueva</p>`
		} else {
			body = `<p class="question">${esc(stim.text)}</p>`
		}
		return `<p class="prompt">${esc(buzz.prompt)}</p>${buzz.answer && stim.kind !== 'image' ? answerHtml(buzz.answer) : body}${buzz.answer && stim.kind === 'image' ? answerHtml({ ...buzz.answer, cover: undefined }) : ''}`
	}

	function actStage(s: GiraSnapshot) {
		const act = s.act!
		const actor = s.players[act.actor]
		const audience = act.mode === 'team' ? `Adivina su equipo: ${act.guessers.map((id) => esc(s.players[id].name)).join(', ')}` : 'Adivinan todos'
		const canvas = act.kind === 'dibuja' && act.state !== 'ready' ? `<canvas class="draw" id="draw" width="${DRAW_SIZE}" height="${DRAW_SIZE}"></canvas>` : ''
		const timer = act.state === 'running' ? '<div class="timer" id="timer"></div>' : ''
		const body = act.answer ? answerHtml(act.answer) : `<div class="actor"><div class="big-chr">${chr(actor, moodOf(actor, s))}</div><p class="muted">${audience}</p></div>`
		return `<p class="prompt">${esc(MINIS[act.kind].name)}: ${esc(actor.name)}</p>${timer}${canvas || body}${canvas && act.answer ? answerHtml(act.answer) : ''}`
	}

	function wheelStage(s: GiraSnapshot) {
		const mini = s.mini!
		if (!mini.id) {
			const chooser = s.players[mini.chooser!]
			return `<p class="prompt">Va último y elige prueba</p><div class="actor"><div class="big-chr">${chr(chooser, 'thinking')}</div><p class="question">${esc(chooser.name)}</p></div>`
		}
		const info = MINIS[mini.id]
		return `<p class="prompt">Ronda ${s.round}</p><div class="wheel"><div class="vinyl spin"><i></i></div><p class="question pop">${esc(info.name)}</p>${modeBadge(s)}<p class="how">${esc(info.how)}</p></div>`
	}

	function renderStage(s: GiraSnapshot) {
		const showBoard = s.phase === 'dice' || s.phase === 'move'
		$('board').hidden = !showBoard
		$('show').hidden = showBoard
		renderBoard(s)
		if (showBoard) return
		let html = ''
		if (s.phase === 'loading') html = '<div class="loading"><div class="reel"></div><p class="muted">Afinando…</p></div>'
		else if (s.phase === 'wheel' && s.mini) html = wheelStage(s)
		else if (s.phase === 'buzz' && s.buzz) html = buzzStage(s)
		else if (s.phase === 'act' && s.act) html = actStage(s)
		const hadCanvas = Boolean(document.getElementById('draw'))
		setHtml('show', html)
		drawStrokes(s)
		// A phone may be scrolled down to the buttons when the canvas appears
		if (!hadCanvas && iDraw(s)) document.getElementById('draw')?.scrollIntoView({ block: 'center' })
		updateTimer()
	}

	// ── Seats (players) ─────────────────────────────────────────────────────────

	function renderSeats(s: GiraSnapshot) {
		const lit = s.buzz?.answering ?? s.act?.actor ?? (s.phase === 'wheel' && !s.mini?.id ? s.mini?.chooser : undefined)
		const inMini = s.phase === 'buzz' || s.phase === 'act'
		setHtml('seats', s.players.map((player) => {
			const roll = s.dice?.find((r) => r.player === player.id)
			const dice = roll && (s.phase === 'dice' || s.phase === 'move') ? `<span class="die${roll.value ? ' rolled' : ''}" title="Dado de ${roll.min} a ${roll.max}">${roll.value ?? `${roll.min}–${roll.max}`}</span>` : ''
			const score = inMini ? `<strong class="score">${player.points}</strong>` : dice
			return `<div class="seat${player.id === lit ? ' on' : ''}" data-seat="${player.id}" style="--c:${player.color}">
				<div class="token">${chr(player, moodOf(player, s))}</div>
				<div class="who"><b>${esc(player.name)}</b><small>Casilla ${player.pos} de ${s.board.length - 1}${player.pads ? ` · ${player.pads} mando${player.pads > 1 ? 's' : ''}` : ''}</small></div>
				${score}
			</div>`
		}).join(''))
	}

	// ── Controls ────────────────────────────────────────────────────────────────

	function wheelControls(s: GiraSnapshot) {
		const mini = s.mini!
		if (!mini.id) {
			const chooser = s.players[mini.chooser!]
			if (!mine(chooser)) return `<p class="status">Elige ${named(chooser)}${chooser.pads && ctx.role !== 'pad' ? ' desde su mando' : ''}.</p>`
			return `<p>¿A qué jugamos?</p>${mini.options!.map((id) => button('pick', esc(MINIS[id].name), chooser.id, 'ghost wide', `data-id="${id}"`)).join('')}`
		}
		return `<p class="pad-mini">${esc(MINIS[mini.id].name)} ${modeBadge(s)}</p>${canAct ? button('go', '¡A jugar!', sender(), 'primary wide big') : '<p class="status">Empieza la prueba…</p>'}`
	}

	type Timeline = Extract<Stimulus, { kind: 'timeline' }>
	const arranged = (stim: Timeline) => stim.order.map((label) => stim.songs.find((song) => song.label === label)!)

	/** Línea de tiempo: the answerer drags the songs (or moves them with ▲▼, which a TV remote can reach) and sends */
	function arrangeControls(stim: Timeline, player: Player) {
		const rows = arranged(stim).map((song, i, all) => `<li data-label="${esc(song.label)}">
			<span class="grip" aria-hidden="true">⠿</span><b>${esc(song.label)}</b>${song.cover ? `<img alt="" src="${esc(song.cover)}">` : '<i></i>'}
			<span class="what"><span>${esc(song.title)}</span><small>${esc(song.artist)}</small></span>
			${button('move', '▲', player.id, 'ghost', `data-label="${esc(song.label)}" data-dir="-1" aria-label="Subir"${i === 0 ? ' disabled' : ''}`)}
			${button('move', '▼', player.id, 'ghost', `data-label="${esc(song.label)}" data-dir="1" aria-label="Bajar"${i === all.length - 1 ? ' disabled' : ''}`)}
		</li>`)
		return `<p class="status">Arrastra de la más antigua (arriba) a la más nueva (abajo).</p>
			<ol class="arrange" data-player="${player.id}">${rows.join('')}</ol>${button('send', 'Enviar orden', player.id, 'primary wide')}`
	}

	function buzzControls(s: GiraSnapshot) {
		const buzz = s.buzz!
		const neutral = sender()
		const again = buzz.stimulus.kind === 'audio' && !buzz.done && canAct ? button('again', 'Otra vez', neutral) : ''
		if (buzz.done) return `<p class="msg">${esc(buzz.msg)}</p>${canAct ? button('next', 'Siguiente', neutral, 'primary wide') : ''}`
		if (buzz.answering !== undefined) {
			const answering = s.players[buzz.answering]
			const iAnswer = ctx.role === 'pad' && ctx.player === buzz.answering
			if (!buzz.answer && buzz.stimulus.kind === 'timeline') {
				if (mine(answering)) return arrangeControls(buzz.stimulus, answering)
				// Saying it aloud still works if the phone fails
				return `<p class="status">${named(answering)} ordena las canciones${answering.pads ? ' en su móvil' : ''}.</p><div class="row">${canAct ? button('show', 'Ver respuesta', neutral) : ''}</div>`
			}
			if (!buzz.answer) return `<p class="status">Responde ${named(answering)} en voz alta.</p><div class="row">${canAct ? button('show', 'Ver respuesta', neutral, 'primary') : ''}${again}</div>`
			if (iAnswer || !canAct) return '<p class="status">Los demás deciden si vale…</p>'
			return `<p class="status">¿Ha acertado ${named(answering)}?</p><div class="row">${button('judge', 'Acertó', neutral, 'primary', 'data-ok="1"')}${button('judge', 'Falló', neutral, 'ghost', 'data-ok="0"')}</div>`
		}
		// In a duel only the two rivals get a buzzer; the encore is never a duel
		const duel = buzz.bis === undefined ? s.mini?.duel : undefined
		const mayBuzz = (player: Player) => mine(player) && (!duel || duel.includes(player.id))
		const buzzers = s.players.filter(mayBuzz).map((player) => `<button class="buzzer" data-act="buzz" data-player="${player.id}" style="--c:${player.color}"><b>¡Lo sé!</b>${ctx.role === 'host' ? `<small>${esc(player.name)}</small>` : ''}</button>`).join('')
		const more = buzz.step < buzz.steps - 1 && canAct ? button('more', `Más pista (valdrá ${[3, 2, 1][buzz.step + 1]})`, neutral) : ''
		return `<p class="status">Vale <b>${buzz.value}</b> ${buzz.value === 1 ? 'punto' : 'puntos'}. Quien falle pierde 1 y nadie más puede responder.</p>
			<div class="buzzers">${buzzers}</div><div class="row">${more}${again}${canAct ? button('giveup', 'Nadie lo sabe', neutral) : ''}</div>`
	}

	function secretBox(s: GiraSnapshot, actor: Player) {
		const lines = s.act!.secret.map((line, i) => `<p class="${i === 0 && s.act!.kind !== 'recitala' ? 'answer' : ''}">${esc(line)}</p>`).join('')
		// On the shared screen the secret stays covered until the actor holds the button down
		if (ctx.role === 'host') return `<div class="secret peek"><button class="ghost wide" data-ui="peek">Mantén pulsado para ver (que solo mire ${esc(actor.name)})</button><div class="secret-body">${lines}</div></div>`
		return `<div class="secret"><div class="secret-body">${lines}</div></div>`
	}

	function actControls(s: GiraSnapshot) {
		const act = s.act!
		const actor = s.players[act.actor]
		const id = actor.id
		if (act.state === 'done') return `<p class="msg">${esc(act.msg)}</p>${canAct ? button('next', 'Siguiente', sender(), 'primary wide') : ''}`
		if (!mine(actor)) {
			const text = act.state === 'ready' ? `${named(actor)} se prepara${actor.pads && ctx.role !== 'pad' ? ' en su mando' : ''}…` : act.state === 'rebound' ? 'Rebote: el otro equipo tiene un intento.' : '¡Adivinad en voz alta!'
			return `<p class="status">${text}</p>${act.msg ? `<p class="msg">${esc(act.msg)}</p>` : ''}`
		}
		const names = (ids: number[]) => ids.map((p) => button('got', `Lo adivinó ${esc(s.players[p].name)}`, id, 'ghost', `data-by="${p}"`)).join('')
		if (act.state === 'ready') {
			return `<p>${esc(MINIS[act.kind].how)}</p>${secretBox(s, actor)}${act.msg ? `<p class="msg">${esc(act.msg)}</p>` : ''}
				<div class="row">${button('start', '¡Empezar!', id, 'primary')}${actor.passUsed || !act.guessers.length ? '' : button('pass', 'Pasar el foco', id)}</div>`
		}
		if (act.state === 'rebound') return `<p class="status">Rebote: ¿lo adivina alguien del otro equipo?</p><div class="row">${names(act.rivals)}${button('nobody', 'Nadie', id)}</div>`
		const clear = act.kind === 'dibuja' ? button('clear', 'Borrar el dibujo', id) : ''
		const got = act.mode === 'team' ? button('got', '¡Adivinado!', id, 'primary wide big') : `<div class="row">${names(act.guessers)}</div>`
		return `${act.kind === 'dibuja' ? '<p class="status">Dibuja arriba, sin letras ni números.</p>' : secretBox(s, actor)}${got}${clear}`
	}

	function diceControls(s: GiraSnapshot) {
		const pending = s.dice!.filter((roll) => roll.value === undefined)
		const buttons = pending.filter((roll) => mine(s.players[roll.player])).map((roll) => `<button class="buzzer" data-act="roll" data-player="${roll.player}" style="--c:${s.players[roll.player].color}"><b>Tirar</b><small>${ctx.role === 'host' ? `${esc(s.players[roll.player].name)} · ` : ''}dado de ${roll.min} a ${roll.max}</small></button>`).join('')
		return `<p class="status">Quien gana la prueba tira un dado mejor; el último, uno más corto.</p><div class="buzzers">${buttons}</div>
			${ctx.role === 'host' && pending.length ? button('rollAll', 'Tirar todos', SCREEN) : ''}${pending.length ? '' : '<p class="muted">Allá van…</p>'}`
	}

	function moveControls(s: GiraSnapshot) {
		const move = s.move!
		return `<div class="log">${move.log.map((line) => `<p class="${line.tone}">${esc(line.text)}</p>`).join('')}</div>${move.done && canAct ? button('next', 'Siguiente', sender(), 'primary wide') : ''}`
	}

	function renderControls(s: GiraSnapshot) {
		let html = ''
		if (s.error) html = `<p class="bad">${esc(s.error)}</p>${ctx.host ? '<button class="primary wide" data-ui="retry">Reintentar</button>' : ''}`
		else if (s.phase === 'loading') html = '<p class="muted">Cargando la música…</p>'
		else if (s.phase === 'wheel' && s.mini) html = wheelControls(s)
		else if (s.phase === 'buzz' && s.buzz) html = buzzControls(s)
		else if (s.phase === 'act' && s.act) html = actControls(s)
		else if (s.phase === 'dice' && s.dice) html = diceControls(s)
		else if (s.phase === 'move' && s.move) html = moveControls(s)
		const hadArrange = Boolean(root.querySelector('.arrange'))
		setHtml('controls', html)
		// The song rows don't scroll the page (they are dragged), so bring the list and its button into view
		if (!hadArrange) root.querySelector('.arrange')?.parentElement?.lastElementChild?.scrollIntoView({ block: 'end' })
	}

	// ── Lobby and end ───────────────────────────────────────────────────────────

	function qrSvg(url: string) {
		const qr = qrcode(0, 'M')
		qr.addData(url)
		qr.make()
		return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
	}

	function lobbyHtml(s: GiraSnapshot) {
		const players = s.players.map((player) => `<div class="seat" style="--c:${player.color}">
				${ctx.host ? `<button class="token" data-ui="avatar" data-player="${player.id}" title="Cambiar personaje">${chr(player, 'happy')}</button>` : `<div class="token">${chr(player, 'happy')}</div>`}
				${ctx.host ? `<input class="name" data-keep="1" data-ui="name" data-player="${player.id}" value="${esc(player.name)}" maxlength="24" aria-label="Nombre del jugador">` : `<div class="who"><b>${esc(player.name)}</b></div>`}
				<small>${player.pads ? `${player.pads} mando${player.pads > 1 ? 's' : ''}` : 'sin mando'}</small>
			</div>`).join('')
		if (!ctx.host) {
			const me = ctx.player != null ? s.players[ctx.player] : null
			return `<div class="panel"><h2>Sala ${esc(s.room)}</h2><p>${me ? `Eres ${named(me)}. ` : ''}Esperando a que empiece la gira en la pantalla…</p><div class="seats">${players}</div></div>`
		}
		const select = (key: string, label: string, options: [string | number, string][], current: string | number) =>
			`<label>${label}<select data-opt="${key}">${options.map(([value, text]) => `<option value="${value}"${String(current) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`
		return `<div class="lobby">
			<div class="panel join">
				<h2>Unirse con el móvil</h2>
				<div class="qr">${ctx.joinUrl ? qrSvg(ctx.joinUrl) : ''}</div>
				<p class="code">${esc(s.room)}</p>
				<p class="muted">Escanead el código o entrad en <b>${esc((ctx.joinUrl ?? '').replace(/^https?:\/\//, '').replace(/\?.*$/, ''))}</b> y escribid el código de sala. Lo mejor es un móvil por jugador.</p>
				<p class="muted">Quien no tenga mando juega desde esta pantalla.</p>
			</div>
			<div class="panel">
				<h2>Artistas de la gira</h2>
				<div class="seats">${players}</div>
				<div class="row">
					<button class="ghost" data-ui="addPlayer"${s.players.length >= MAX_PLAYERS ? ' disabled' : ''}>Añadir jugador</button>
					<button class="ghost" data-ui="removePlayer"${s.players.length <= MIN_PLAYERS ? ' disabled' : ''}>Quitar el último</button>
				</div>
				<h2>La gira</h2>
				<div class="row">
					${Object.keys(ctx.categories).length > 1 ? select('provider', 'Fuente', [[MusicProvider.Deezer, 'Deezer'], [MusicProvider.ITunes, 'iTunes (Apple)']], s.opts.provider) : ''}
					${select('category', 'Música', categoriesOf(s.opts.provider).map((name, i) => [i, name]), s.opts.category)}
					${select('length', 'Duración', [[BoardLength.Short, 'Corta (20 casillas)'], [BoardLength.Medium, 'Media (30 casillas)'], [BoardLength.Long, 'Larga (40 casillas)']], s.opts.length)}
				</div>
				${s.error ? `<p class="bad">${esc(s.error)}</p>` : ''}
				<button class="primary wide big" data-ui="start">Empezar la gira</button>
			</div>
		</div>`
	}

	function endHtml(s: GiraSnapshot) {
		const winner = s.winner !== undefined ? s.players[s.winner] : null
		const ranked = [...s.players].sort((a, b) => (b.id === s.winner ? 1 : 0) - (a.id === s.winner ? 1 : 0) || b.pos - a.pos)
		const goal = Math.max(1, s.board.length - 1)
		return `<div class="panel end">
			<h2 class="winner" style="color:${winner?.color ?? 'inherit'}">${winner ? `${esc(winner.name)} llena ${esc(venueOf(s.board).phrase)}` : 'Fin de la gira'}</h2>
			<div class="podium">${ranked.map((player, i) => `<div class="bar" style="--c:${player.color};--w:${Math.max(6, Math.round((player.pos / goal) * 100))}%;--d:${i * 0.15}s"><i></i><div><span class="pos">${i + 1}º</span><span class="token">${chr(player, moodOf(player, s))}</span><span><b>${esc(player.name)}</b> · casilla ${player.pos}</span></div></div>`).join('')}</div>
			${ctx.host ? '<div class="row"><button class="primary" data-ui="start">Otra gira</button><button class="ghost" data-ui="lobby">Cambiar jugadores o ajustes</button></div>' : ''}
		</div>`
	}

	// ── Timer, drawing and sound ────────────────────────────────────────────────

	function updateTimer() {
		const timer = root.querySelector('#timer')
		if (!timer || !snap?.act?.endsAt) return
		const left = Math.max(0, Math.ceil((snap.act.endsAt - (Date.now() + clockOffset)) / 1000))
		timer.textContent = String(left)
		timer.classList.toggle('hurry', left <= 10)
	}
	setInterval(updateTimer, 250)

	/** True while this device is the one drawing: its canvas is not repainted from the snapshot */
	const iDraw = (s: GiraSnapshot) => !!s.act && s.act.kind === 'dibuja' && s.act.state === 'running' && mine(s.players[s.act.actor])
	let localStrokes = 0

	function paintStroke(canvas: HTMLCanvasElement, points: number[]) {
		const g = canvas.getContext('2d')!
		g.lineWidth = 9
		g.lineCap = g.lineJoin = 'round'
		g.strokeStyle = '#0b0f18'
		g.beginPath()
		g.moveTo(points[0], points[1])
		if (points.length === 2) g.lineTo(points[0] + 0.1, points[1] + 0.1)
		for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
		g.stroke()
	}

	function drawStrokes(s: GiraSnapshot) {
		const canvas = root.querySelector<HTMLCanvasElement>('#draw')
		if (!canvas || !s.act) return
		// The artist sees their own lines at once; only a wipe needs to come back from the host
		if (iDraw(s) && (s.act.strokes.length > 0 || localStrokes === 0)) return
		canvas.getContext('2d')!.clearRect(0, 0, DRAW_SIZE, DRAW_SIZE)
		localStrokes = 0
		for (const stroke of s.act.strokes) if (stroke.length >= 2) paintStroke(canvas, stroke)
	}

	let pendingPoints: number[] = []
	let pendingFresh = false
	let drawing = false
	// Kept apart from pendingPoints, which empties on every send: the line must not break there
	let lastPoint: number[] = []
	const toCanvas = (canvas: HTMLCanvasElement, event: PointerEvent) => {
		const box = canvas.getBoundingClientRect()
		return [Math.round(((event.clientX - box.left) / box.width) * DRAW_SIZE), Math.round(((event.clientY - box.top) / box.height) * DRAW_SIZE)]
	}
	function sendStrokes() {
		if (!pendingPoints.length || !snap?.act) return
		ctx.act(snap.act.actor, { a: 'stroke', points: pendingPoints, fresh: pendingFresh })
		pendingPoints = []
		pendingFresh = false
	}
	setInterval(sendStrokes, STROKE_SEND_MS)

	root.addEventListener('pointerdown', (event) => {
		const canvas = (event.target as HTMLElement).closest<HTMLCanvasElement>('#draw')
		if (!canvas || !snap || !iDraw(snap)) return
		event.preventDefault()
		canvas.setPointerCapture(event.pointerId)
		drawing = true
		sendStrokes()
		const point = toCanvas(canvas, event)
		pendingPoints = [...point]
		lastPoint = point
		pendingFresh = true
		localStrokes++
		paintStroke(canvas, point)
	})
	root.addEventListener('pointermove', (event) => {
		const canvas = (event.target as HTMLElement).closest<HTMLCanvasElement>('#draw')
		if (!drawing || !canvas) return
		const point = toCanvas(canvas, event)
		paintStroke(canvas, [...lastPoint, ...point])
		lastPoint = point
		pendingPoints.push(...point)
	})
	const stopDrawing = () => { if (drawing) { drawing = false; sendStrokes() } }
	root.addEventListener('pointerup', stopDrawing)
	root.addEventListener('pointercancel', stopDrawing)

	function playSound(s: GiraSnapshot) {
		const stim = s.buzz?.stimulus
		if (!ctx.playClip || !stim || stim.kind !== 'audio' || s.buzz?.done) return
		const key = `${stim.url}#${stim.play}`
		if (key === lastPlay) return
		lastPlay = key
		ctx.playClip(stim.url, stim.seconds)
	}

	// ── Effects ─────────────────────────────────────────────────────────────────

	function playFx(s: GiraSnapshot, effects: Fx[]) {
		for (const fx of effects) {
			const player = fx.player != null ? s.players[fx.player] : undefined
			const seat = fx.player != null ? root.querySelector<HTMLElement>(`[data-seat="${fx.player}"]`) : null
			if (fx.kind === 'correct') { confetti(70, player?.color); replay(seat, 'jump'); if (player) flash(player.id, pickMood('correct', fx.id)) }
			if (fx.kind === 'wrong') { replay(seat, 'shake'); if (player) flash(player.id, pickMood('wrong', fx.id)) }
			if (fx.kind === 'end') confetti(200, player?.color)
			if (fx.kind === 'stamp') {
				const stamp = $('stamp')
				stamp.textContent = fx.text ?? ''
				stamp.style.setProperty('--c', player?.color ?? 'var(--amber)')
				stamp.hidden = false
				replay(stamp, 'slam')
				setTimeout(() => { stamp.hidden = true }, 1700)
			}
			if (fx.kind === 'score' && seat && fx.text && MOTION) {
				const box = seat.getBoundingClientRect()
				const float = document.createElement('span')
				float.className = `float${fx.text.startsWith('-') ? ' neg' : ''}`
				float.textContent = fx.text
				float.style.left = `${box.right - 70}px`
				float.style.top = `${box.top}px`
				$('floats').append(float)
				setTimeout(() => float.remove(), 1300)
			}
		}
	}

	// ── Input ───────────────────────────────────────────────────────────────────

	function toCommand(data: DOMStringMap): GiraCommand {
		if (data.act === 'pick') return { a: 'pick', id: data.id as any }
		if (data.act === 'judge') return { a: 'judge', ok: data.ok === '1' }
		if (data.act === 'move') return { a: 'order', labels: moved(data.label!, Number(data.dir)) }
		if (data.act === 'got') return { a: 'got', by: data.by === undefined ? undefined : Number(data.by) }
		return { a: data.act } as GiraCommand
	}

	root.addEventListener('click', (event) => {
		const target = (event.target as HTMLElement).closest<HTMLElement>('button')
		if (!target || !snap) return
		const data = target.dataset
		if (data.act) return ctx.act(Number(data.player), toCommand(data))
		if (data.ui === 'fullscreen') {
			const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
			return void done.catch(() => {})
		}
		const host = ctx.host
		if (!host) return
		if (data.ui === 'avatar') host.cycleAvatar(Number(data.player))
		if (data.ui === 'addPlayer') host.addPlayer()
		if (data.ui === 'removePlayer') host.removeLastPlayer()
		if (data.ui === 'start') void host.start()
		if (data.ui === 'lobby') host.backToLobby()
		if (data.ui === 'retry') void host.retry()
	})

	/** The current timeline order with one song moved a place up (-1) or down (+1) */
	function moved(label: string, direction: number) {
		const stim = snap?.buzz?.stimulus
		const order = stim?.kind === 'timeline' ? [...stim.order] : []
		const from = order.indexOf(label)
		const to = from + direction
		if (from < 0 || to < 0 || to >= order.length) return order
		;[order[from], order[to]] = [order[to], order[from]]
		return order
	}

	// Línea de tiempo: drag a song by any part of its row except the ▲▼ buttons. The row moves in the
	// page as it passes its neighbours' middle, and every new order goes to the screen at once.
	root.addEventListener('pointerdown', (event) => {
		const row = (event.target as HTMLElement).closest<HTMLElement>('.arrange li')
		if (!row || (event.target as HTMLElement).closest('button')) return
		const list = row.parentElement!
		dragging = { row, list, player: Number(list.dataset.player) }
		row.setPointerCapture(event.pointerId)
		row.classList.add('lifted')
	})
	root.addEventListener('pointermove', (event) => {
		if (!dragging) return
		const { row, list, player } = dragging
		const others = [...list.children].filter((other) => other !== row)
		const before = others.find((other) => {
			const box = other.getBoundingClientRect()
			return event.clientY < box.top + box.height / 2
		})
		if (before === row.nextElementSibling || (!before && row === list.lastElementChild)) return
		list.insertBefore(row, before ?? null)
		const labels = [...list.children].map((item) => (item as HTMLElement).dataset.label!)
		ctx.act(player, { a: 'order', labels })
	})
	const drop = () => {
		if (!dragging) return
		dragging.row.classList.remove('lifted')
		dragging = null
		// The rows were moved by hand, so the last painted html no longer matches the page
		lastHtml.delete('controls')
		if (snap) paint(snap)
	}
	for (const type of ['pointerup', 'pointercancel']) root.addEventListener(type, drop)

	// Hold to peek: the secret shows only while the button is held down
	const setPeek = (event: Event, on: boolean) => {
		const peek = (event.target as HTMLElement).closest('[data-ui="peek"]')
		peek?.closest('.secret')?.classList.toggle('show', on)
	}
	root.addEventListener('pointerdown', (event) => setPeek(event, true))
	for (const type of ['pointerup', 'pointerleave', 'pointercancel']) root.addEventListener(type, (event) => setPeek(event, false), true)

	root.addEventListener('change', (event) => {
		const field = event.target as HTMLInputElement | HTMLSelectElement
		if (!ctx.host) return
		if (field.dataset.ui === 'name') return ctx.host.renamePlayer(Number(field.dataset.player), field.value)
		// Each provider has its own categories, so a new provider starts from its first one
		const provider = Object.values(MusicProvider).find((value) => value === field.value)
		const length = Object.values(BoardLength).find((value) => value === field.value)
		if (field.dataset.opt === 'provider' && provider) ctx.host.setOptions({ provider, category: 0 })
		if (field.dataset.opt === 'category') ctx.host.setOptions({ category: Number(field.value) })
		if (field.dataset.opt === 'length' && length) ctx.host.setOptions({ length })
	})
	// A name field with focus postpones the repaint: catch up when it loses focus
	root.addEventListener('focusout', () => setTimeout(() => snap && paint(snap), 0))

	// Life of their own: every so often a calm character makes a random gesture
	setInterval(() => {
		const idle = [...root.querySelectorAll('.seat .chr.mood-calm, .seat .chr.mood-happy, .seat .chr.mood-thinking, .seat .chr.mood-bored, .seat .chr.mood-hmm')]
		const one = idle[Math.floor(Math.random() * idle.length)]
		if (!one) return
		const act = IDLE_ACTS[Math.floor(Math.random() * IDLE_ACTS.length)]
		one.classList.add(act)
		setTimeout(() => one.classList.remove(act), 1700)
	}, 2300)

	// ── Painting ────────────────────────────────────────────────────────────────

	function paint(s: GiraSnapshot) {
		const inGame = s.phase !== 'lobby' && s.phase !== 'end'
		const lit = s.buzz?.answering ?? s.act?.actor
		root.style.setProperty('--team', inGame && lit !== undefined ? s.players[lit].color : 'var(--amber)')
		root.dataset.phase = s.phase
		root.classList.toggle('my-turn', ctx.role === 'pad' && inGame && lit === ctx.player)
		$('layout').hidden = !inGame
		$('full').hidden = inGame
		renderMarquee(s)
		if (inGame) {
			renderStage(s)
			renderSeats(s)
			renderControls(s)
		} else {
			setHtml('full', s.phase === 'lobby' ? lobbyHtml(s) : endHtml(s))
			lastHtml.delete('controls')
			lastHtml.delete('show')
		}
	}

	return {
		update(s: GiraSnapshot) {
			if (snap && s.room === snap.room && s.v < snap.v) return // arrived late
			const fresh = !snap || s.v !== snap.v
			const first = !snap
			snap = s
			if (fresh) clockOffset = s.clock - Date.now()
			paint(s)
			playSound(s)
			const effects = (s.fx ?? []).filter((fx) => fx.id > lastFx)
			if (effects.length) {
				lastFx = Math.max(...effects.map((fx) => fx.id))
				if (!first) playFx(s, effects) // joining mid-game does not replay old effects
			}
		},
		setStatus(next: ChannelStatus) {
			status = next
			if (snap) renderMarquee(snap)
		},
	}
}
