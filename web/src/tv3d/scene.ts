// The TV test screen (`/?tv3d`): a small 3D board (the real road shape, a token that hops along it,
// a die that lands on a chosen value and stage lights) to see how smoothly a TV browser draws it
// before the real 3D board is built (#41). Loaded with a dynamic import, so phones never download
// three.js. It shows the frame rate, the quality level and what the GPU says about itself.
import * as THREE from 'three'
import { routePoints } from '../route'
import { FrameWatch, Look, QUALITY_LABELS, Quality, SETTINGS, initialQuality, stepSharpness } from './quality'

const SQUARES = 30
/** Board units per route percent: the route is 0-100 wide, the board about 40 units */
const SCALE = 0.42
const HOP_MS = 420
const PAUSE_MS = 900
const ROLL_MS = 1400
const COLORS = [0xf6b93b, 0xe8505b, 0x4dd4ac, 0x7cb7ff, 0xb48cff]

/** Rotation that leaves each value on top. Faces in BoxGeometry order: +x, -x, +y, -y, +z, -z */
const FACE_VALUES = [2, 5, 1, 6, 3, 4]
const VALUE_ROTATION: Record<number, [number, number, number]> = {
	1: [0, 0, 0],
	6: [Math.PI, 0, 0],
	2: [0, 0, Math.PI / 2],
	5: [0, 0, -Math.PI / 2],
	3: [-Math.PI / 2, 0, 0],
	4: [Math.PI / 2, 0, 0],
}

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function webglCaps() {
	const probe = document.createElement('canvas')
	const gl2 = probe.getContext('webgl2')
	const gl = gl2 ?? probe.getContext('webgl')
	if (!gl) return null
	const info = gl.getExtension('WEBGL_debug_renderer_info')
	const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'desconocida'
	const nav = navigator as Navigator & { deviceMemory?: number }
	return {
		webgl2: !!gl2,
		maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
		memoryGb: nav.deviceMemory,
		cores: nav.hardwareConcurrency || undefined,
		gpu,
	}
}

function pipTexture(value: number) {
	const size = 128
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = size
	const g = canvas.getContext('2d')!
	g.fillStyle = '#fdf8ec'
	g.fillRect(0, 0, size, size)
	const spots: Record<number, [number, number][]> = {
		1: [[2, 2]],
		2: [[1, 1], [3, 3]],
		3: [[1, 1], [2, 2], [3, 3]],
		4: [[1, 1], [3, 1], [1, 3], [3, 3]],
		5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
		6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
	}
	g.fillStyle = value === 1 ? '#e8505b' : '#1a1204'
	for (const [x, y] of spots[value]) {
		g.beginPath()
		g.arc((x * size) / 4, (y * size) / 4, size / 11, 0, Math.PI * 2)
		g.fill()
	}
	const texture = new THREE.CanvasTexture(canvas)
	texture.colorSpace = THREE.SRGBColorSpace
	return texture
}

/** A round soft spot, white in the middle: tinted for light pools, dark for blob shadows */
function softSpotTexture() {
	const size = 128
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = size
	const g = canvas.getContext('2d')!
	const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
	gradient.addColorStop(0, 'rgba(255,255,255,1)')
	gradient.addColorStop(1, 'rgba(255,255,255,0)')
	g.fillStyle = gradient
	g.fillRect(0, 0, size, size)
	return new THREE.CanvasTexture(canvas)
}

interface Paint { color?: number; map?: THREE.Texture; roughness?: number; metalness?: number }

/** Every surface has two materials, one per look, so a level change only swaps them */
class Wardrobe {
	private meshes: { mesh: THREE.Mesh; rich: THREE.Material[]; cartoon: THREE.Material[] }[] = []

	dress(mesh: THREE.Mesh, paints: Paint[], cartoonUnlit = false) {
		const rich = paints.map((paint) => new THREE.MeshStandardMaterial(paint))
		// Lambert is lit once per pixel with no reflections: much cheaper than the standard material
		const cartoon = paints.map(({ color, map }) => (cartoonUnlit ? new THREE.MeshBasicMaterial({ color, map }) : new THREE.MeshLambertMaterial({ color, map })))
		this.meshes.push({ mesh, rich, cartoon })
		return mesh
	}

	wear(look: Look) {
		for (const { mesh, rich, cartoon } of this.meshes) {
			const set = look === Look.Rich ? rich : cartoon
			mesh.material = set.length === 1 ? set[0] : set
			for (const material of set) material.needsUpdate = true // shadows may have changed
		}
	}
}

function noWebgl(root: HTMLElement) {
	root.innerHTML = `<div class="home"><h1 class="brand big">La Gira</h1><div class="panel"><h2>Esta pantalla no tiene 3D</h2>
		<p>El navegador no ofrece WebGL. No pasa nada: aquí se jugará con el tablero de siempre.</p>
		<a href="./"><button class="primary wide">Volver</button></a></div></div>`
}

export function startTvTest(root: HTMLElement) {
	const caps = webglCaps()
	if (!caps) return noWebgl(root)

	// `&calidad=alta|media|baja` fixes a level from the start, to compare levels or bookmark one on a TV;
	// `&escala=` fixes the drawing resolution and `&suavizado=si` smooths edges (set by the buttons too)
	const params = new URLSearchParams(location.search)
	const asked = { alta: Quality.High, media: Quality.Medium, baja: Quality.Low }[params.get('calidad') ?? '']
	const devicePixels = window.devicePixelRatio || 1
	const askedScale = Number(params.get('escala'))
	let sharpness: number | undefined = askedScale > 0 ? Math.min(askedScale, Math.max(1, devicePixels)) : undefined
	const smooth = params.get('suavizado') === 'si'
	let chosen: Quality | 'auto' = asked ?? 'auto'
	let watch = asked ? new FrameWatch(asked, false) : new FrameWatch(initialQuality(caps))

	root.innerHTML = `<div class="tv3d">
		<canvas class="tv3d-canvas"></canvas>
		<div class="tv3d-hud">
			<h1>Prueba 3D</h1>
			<p class="tv3d-fps"><b data-fps>…</b> fps · calidad <b data-quality></b></p>
			<p class="muted">WebGL ${caps.webgl2 ? '2' : '1'} · ${esc(caps.gpu)}</p>
			<p class="muted" data-size></p>
			<p class="tv3d-die">Dado: <b data-die>–</b></p>
			<div class="tv3d-buttons">
				${['auto', Quality.High, Quality.Medium, Quality.Low].map((q) => `<button class="ghost small" data-q="${q}">${q === 'auto' ? 'Automática' : QUALITY_LABELS[q as Quality]}</button>`).join('')}
			</div>
			<div class="tv3d-buttons">
				<button class="ghost small" data-sharp="-1">Nitidez −</button>
				<button class="ghost small" data-sharp="1">Nitidez +</button>
				<button class="ghost small" data-smooth>Suavizado: ${smooth ? 'sí' : 'no'}</button>
				<a href="./"><button class="ghost small">Volver</button></a>
			</div>
			<p class="muted">Mira si se mueve suave. Si la calidad baja sola, la tele va justa.</p>
		</div>
	</div>`
	const canvas = root.querySelector<HTMLCanvasElement>('.tv3d-canvas')!
	const show = (name: string, text: string) => (root.querySelector(`[data-${name}]`)!.textContent = text)

	// Antialiasing only when asked: it can multiply the work per pixel, though on many TV chips it is almost free
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: smooth, powerPreference: 'high-performance' })
	renderer.shadowMap.type = THREE.PCFSoftShadowMap
	const scene = new THREE.Scene()
	scene.background = new THREE.Color(0x0b0f18)
	scene.fog = new THREE.Fog(0x0b0f18, 30, 70)
	const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200)
	const wardrobe = new Wardrobe()
	const soft = softSpotTexture()

	// Lights: always a soft base; the coloured spotlights sweep the stage like a TV show
	scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x1a1204, 1.1))
	const key = new THREE.DirectionalLight(0xffffff, 1.6)
	key.position.set(-12, 24, 14)
	key.shadow.mapSize.set(1024, 1024)
	Object.assign(key.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 })
	scene.add(key)
	const spots = COLORS.slice(0, 3).map((color, i) => {
		const spot = new THREE.SpotLight(color, 400, 60, 0.35, 0.6)
		spot.position.set(-16 + i * 16, 20, -8)
		scene.add(spot, spot.target)
		return spot
	})
	// The cartoon look paints the spotlights as glowing pools on the floor instead of lighting every pixel
	const pools = COLORS.slice(0, 3).map((color) => {
		const pool = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color, map: soft, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }))
		pool.rotation.x = -Math.PI / 2
		scene.add(pool)
		return pool
	})

	// The stage floor
	const floor = wardrobe.dress(new THREE.Mesh(new THREE.CircleGeometry(40, 64)), [{ color: 0x141b2b, roughness: 0.9 }], true)
	floor.rotation.x = -Math.PI / 2
	floor.receiveShadow = true
	scene.add(floor)

	// The road and its squares, on the same route the 2D board draws
	const squares = routePoints(SQUARES).map((p) => new THREE.Vector3((p.x - 50) * SCALE, 0, (p.y - 50) * SCALE))
	const curve = new THREE.CatmullRomCurve3(squares)
	const road = wardrobe.dress(new THREE.Mesh(new THREE.TubeGeometry(curve, 300, 0.9, 8)), [{ color: 0x2a3550, roughness: 0.7 }])
	road.scale.y = 0.15
	road.receiveShadow = true
	scene.add(road)
	const tileGeometry = new THREE.CylinderGeometry(1.1, 1.2, 0.5, 24)
	squares.forEach((at, i) => {
		const tile = wardrobe.dress(new THREE.Mesh(tileGeometry), [{ color: COLORS[i % COLORS.length], roughness: 0.4, metalness: 0.1 }])
		tile.position.copy(at).setY(0.3)
		tile.castShadow = tile.receiveShadow = true
		scene.add(tile)
	})

	// A token: a pawn in the first player's colour
	const token = new THREE.Group()
	const tokenPaint = { color: 0xe8505b, roughness: 0.35 }
	const body = wardrobe.dress(new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.6, 24)), [tokenPaint])
	body.position.y = 0.8
	const head = wardrobe.dress(new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 16)), [tokenPaint])
	head.position.y = 1.8
	for (const part of [body, head]) part.castShadow = true
	token.add(body, head)
	scene.add(token)

	// The die, beside the board
	const die = wardrobe.dress(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4)), FACE_VALUES.map((value) => ({ map: pipTexture(value), roughness: 0.3 })))
	die.castShadow = true
	// Beside the token, on the camera's side, so it is always in view
	const dieHome = new THREE.Vector3()
	scene.add(die)

	// Without real shadows, a soft dark blob under the pawn and the die keeps them standing on the board
	const blob = (size: number) => {
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color: 0x000000, map: soft, transparent: true, opacity: 0.55, depthWrite: false }))
		mesh.rotation.x = -Math.PI / 2
		scene.add(mesh)
		return mesh
	}
	const tokenBlob = blob(2.4)
	const dieBlob = blob(3.6)

	function apply(quality: Quality) {
		const settings = SETTINGS[quality]
		renderer.setPixelRatio(drawingScale(quality))
		renderer.shadowMap.enabled = settings.shadows
		key.castShadow = settings.shadows
		const rich = settings.look === Look.Rich
		for (const spot of spots) spot.visible = rich
		for (const pool of pools) pool.visible = !rich
		tokenBlob.visible = dieBlob.visible = !settings.shadows
		wardrobe.wear(settings.look)
		show('quality', QUALITY_LABELS[quality] + (chosen === 'auto' ? ' (automática)' : ''))
		resize()
	}

	function drawingScale(quality: Quality) {
		return sharpness ?? Math.min(devicePixels, SETTINGS[quality].pixelRatio)
	}

	/** Keeps the choices in the address, so a reload (the smoothing button needs one) keeps them */
	function remember(name: string, value: string | undefined) {
		const next = new URLSearchParams(location.search)
		if (value === undefined) next.delete(name)
		else next.set(name, value)
		history.replaceState(null, '', `${location.pathname}?${next}`.replace(/=(&|$)/g, '$1'))
	}

	function resize() {
		const width = root.clientWidth || window.innerWidth
		const height = root.clientHeight || window.innerHeight
		renderer.setSize(width, height, false)
		camera.aspect = width / height
		camera.updateProjectionMatrix()
		const buffer = renderer.getDrawingBufferSize(new THREE.Vector2())
		show('size', `Página ${width}×${height} a ×${devicePixels} (${Math.round(width * devicePixels)}×${Math.round(height * devicePixels)} reales) · dibuja ${buffer.x}×${buffer.y}`)
	}

	root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((button) => {
		button.addEventListener('click', () => {
			chosen = button.dataset.q as Quality | 'auto'
			watch = chosen === 'auto' ? new FrameWatch(initialQuality(caps)) : new FrameWatch(chosen, false)
			sharpness = undefined // a level brings its own resolution
			remember('escala', undefined)
			remember('calidad', chosen === 'auto' ? undefined : { [Quality.High]: 'alta', [Quality.Medium]: 'media', [Quality.Low]: 'baja' }[chosen])
			apply(watch.quality)
		})
	})
	root.querySelectorAll<HTMLButtonElement>('[data-sharp]').forEach((button) => {
		button.addEventListener('click', () => {
			sharpness = stepSharpness(drawingScale(watch.quality), Number(button.dataset.sharp) as 1 | -1, devicePixels)
			remember('escala', String(sharpness))
			apply(watch.quality)
		})
	})
	root.querySelector<HTMLButtonElement>('[data-smooth]')!.addEventListener('click', () => {
		remember('suavizado', smooth ? undefined : 'si')
		location.reload() // a WebGL context can't turn antialiasing on or off once created
	})
	window.addEventListener('resize', resize)
	root.querySelector<HTMLButtonElement>(`[data-q="${chosen}"]`)!.focus() // TV remotes move focus with the arrows

	// The show: roll the die, the token hops that many squares, pause, again
	let square = 0
	let phase: 'roll' | 'hop' | 'pause' = 'pause'
	let phaseStart = performance.now()
	let value = 1
	let hopsLeft = 0
	let spin = new THREE.Vector3()
	const cameraAim = new THREE.Vector3()

	token.position.copy(squares[0]).setY(0.55)

	function update(now: number) {
		const t = now - phaseStart
		dieHome.set(cameraAim.x * 0.8 + 7, 1.2, cameraAim.z * 0.8 + 5)
		if (phase !== 'roll') die.position.copy(dieHome)
		if (phase === 'pause' && t > PAUSE_MS) {
			value = 1 + Math.floor(Math.random() * 6)
			spin = new THREE.Vector3(2 + Math.floor(Math.random() * 3), 1 + Math.floor(Math.random() * 2), 1 + Math.floor(Math.random() * 3)).multiplyScalar(Math.PI * 2)
			phase = 'roll'
			phaseStart = now
			show('die', '…')
		} else if (phase === 'roll') {
			const k = Math.min(1, t / ROLL_MS)
			const ease = 1 - (1 - k) ** 3
			const [x, y, z] = VALUE_ROTATION[value]
			// Whole turns ahead of the target, unwinding to land exactly on it
			die.rotation.set(x + spin.x * (1 - ease), y + spin.y * (1 - ease), z + spin.z * (1 - ease))
			die.position.copy(dieHome).setY(dieHome.y + Math.abs(Math.sin(k * Math.PI * 3)) * 3 * (1 - k))
			if (k === 1) {
				show('die', String(value))
				hopsLeft = value
				phase = 'hop'
				phaseStart = now
			}
		} else if (phase === 'hop') {
			const k = Math.min(1, t / HOP_MS)
			const from = squares[square]
			const to = squares[(square + 1) % SQUARES]
			token.position.lerpVectors(from, to, k).setY(0.55 + Math.sin(k * Math.PI) * 1.6)
			if (k === 1) {
				square = (square + 1) % SQUARES
				hopsLeft--
				phaseStart = now
				if (hopsLeft === 0) phase = 'pause'
			}
		}
		spots.forEach((spot, i) => {
			const a = now / 1600 + (i * Math.PI * 2) / 3
			spot.target.position.set(Math.cos(a) * 14, 0, Math.sin(a) * 9)
			pools[i].position.set(spot.target.position.x, 0.05, spot.target.position.z)
		})
		tokenBlob.position.set(token.position.x, 0.58, token.position.z)
		dieBlob.position.set(die.position.x, 0.04, die.position.z)
		// The blob fades as the die bounces up
		;(dieBlob.material as THREE.MeshBasicMaterial).opacity = 0.55 / (1 + Math.max(0, die.position.y - dieHome.y))
		// The camera follows the token from above and behind, smoothly
		cameraAim.lerp(token.position, 0.06)
		camera.position.set(cameraAim.x * 0.6, 26, cameraAim.z * 0.6 + 22)
		camera.lookAt(cameraAim.x * 0.8, 0, cameraAim.z * 0.8)
	}

	apply(watch.quality)
	renderer.setAnimationLoop((now: number) => {
		update(now)
		renderer.render(scene, camera)
		const dropped = watch.frame(now)
		if (dropped) apply(dropped)
		if (watch.fps) show('fps', String(watch.fps))
	})
}
