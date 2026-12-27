// The TV test screen (`/?tv3d`): a small 3D board (the real road shape, a token that hops along it,
// a die that lands on a chosen value and stage lights) to see how smoothly a TV browser draws it
// before the real 3D board is built (#41). Loaded with a dynamic import, so phones never download
// three.js. It shows the frame rate, the quality level and what the GPU says about itself.
import * as THREE from 'three'
import { routePoints } from '../route'
import { FrameWatch, QUALITY_LABELS, Quality, SETTINGS, initialQuality } from './quality'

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

function noWebgl(root: HTMLElement) {
	root.innerHTML = `<div class="home"><h1 class="brand big">La Gira</h1><div class="panel"><h2>Esta pantalla no tiene 3D</h2>
		<p>El navegador no ofrece WebGL. No pasa nada: aquí se jugará con el tablero de siempre.</p>
		<a href="./"><button class="primary wide">Volver</button></a></div></div>`
}

export function startTvTest(root: HTMLElement) {
	const caps = webglCaps()
	if (!caps) return noWebgl(root)

	let chosen: Quality | 'auto' = 'auto'
	let watch = new FrameWatch(initialQuality(caps))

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
				<a href="./"><button class="ghost small">Volver</button></a>
			</div>
			<p class="muted">Mira si se mueve suave. Si la calidad baja sola, la tele va justa.</p>
		</div>
	</div>`
	const canvas = root.querySelector<HTMLCanvasElement>('.tv3d-canvas')!
	const show = (name: string, text: string) => (root.querySelector(`[data-${name}]`)!.textContent = text)

	const renderer = new THREE.WebGLRenderer({ canvas, antialias: watch.quality === Quality.High, powerPreference: 'high-performance' })
	renderer.shadowMap.type = THREE.PCFSoftShadowMap
	const scene = new THREE.Scene()
	scene.background = new THREE.Color(0x0b0f18)
	scene.fog = new THREE.Fog(0x0b0f18, 30, 70)
	const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200)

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

	// The stage floor
	const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x141b2b, roughness: 0.9 }))
	floor.rotation.x = -Math.PI / 2
	floor.receiveShadow = true
	scene.add(floor)

	// The road and its squares, on the same route the 2D board draws
	const squares = routePoints(SQUARES).map((p) => new THREE.Vector3((p.x - 50) * SCALE, 0, (p.y - 50) * SCALE))
	const curve = new THREE.CatmullRomCurve3(squares)
	const road = new THREE.Mesh(new THREE.TubeGeometry(curve, 300, 0.9, 8), new THREE.MeshStandardMaterial({ color: 0x2a3550, roughness: 0.7 }))
	road.scale.y = 0.15
	road.receiveShadow = true
	scene.add(road)
	const tileGeometry = new THREE.CylinderGeometry(1.1, 1.2, 0.5, 24)
	squares.forEach((at, i) => {
		const tile = new THREE.Mesh(tileGeometry, new THREE.MeshStandardMaterial({ color: COLORS[i % COLORS.length], roughness: 0.4, metalness: 0.1 }))
		tile.position.copy(at).setY(0.3)
		tile.castShadow = tile.receiveShadow = true
		scene.add(tile)
	})

	// A token: a pawn in the first player's colour
	const token = new THREE.Group()
	const tokenMaterial = new THREE.MeshStandardMaterial({ color: 0xe8505b, roughness: 0.35 })
	const body = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.6, 24), tokenMaterial)
	body.position.y = 0.8
	const head = new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 16), tokenMaterial)
	head.position.y = 1.8
	for (const part of [body, head]) part.castShadow = true
	token.add(body, head)
	scene.add(token)

	// The die, beside the board
	const die = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4), FACE_VALUES.map((value) => new THREE.MeshStandardMaterial({ map: pipTexture(value), roughness: 0.3 })))
	die.castShadow = true
	// Beside the token, on the camera's side, so it is always in view
	const dieHome = new THREE.Vector3()
	scene.add(die)

	function apply(quality: Quality) {
		const settings = SETTINGS[quality]
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.pixelRatio))
		if (renderer.shadowMap.enabled !== settings.shadows) {
			renderer.shadowMap.enabled = settings.shadows
			key.castShadow = settings.shadows
			scene.traverse((object) => {
				const material = (object as THREE.Mesh).material
				for (const one of Array.isArray(material) ? material : material ? [material] : []) one.needsUpdate = true
			})
		}
		for (const spot of spots) spot.visible = settings.spotlights
		show('quality', QUALITY_LABELS[quality] + (chosen === 'auto' ? ' (automática)' : ''))
		resize()
	}

	function resize() {
		const width = root.clientWidth || window.innerWidth
		const height = root.clientHeight || window.innerHeight
		renderer.setSize(width, height, false)
		camera.aspect = width / height
		camera.updateProjectionMatrix()
		const buffer = renderer.getDrawingBufferSize(new THREE.Vector2())
		show('size', `Pantalla ${width}×${height} · dibuja ${buffer.x}×${buffer.y}`)
	}

	root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((button) => {
		button.addEventListener('click', () => {
			chosen = button.dataset.q as Quality | 'auto'
			watch = chosen === 'auto' ? new FrameWatch(initialQuality(caps)) : new FrameWatch(chosen, false)
			apply(watch.quality)
		})
	})
	window.addEventListener('resize', resize)
	root.querySelector<HTMLButtonElement>('[data-q="auto"]')!.focus() // TV remotes move focus with the arrows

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
		})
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
