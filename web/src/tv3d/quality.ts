// How much the 3D screen draws. TVs differ a lot, so the screen starts from what the device says
// about itself and then trusts its own frame rate: it drops a level when it runs slow, never by brand.
// Pure: no three.js, no DOM, so it is tested on its own.

export enum Quality {
	High = 'high',
	Medium = 'medium',
	Low = 'low',
}

export const QUALITY_LABELS: Record<Quality, string> = {
	[Quality.High]: 'Alta',
	[Quality.Medium]: 'Media',
	[Quality.Low]: 'Baja',
}

/** How surfaces are lit. On a TV the cost of each pixel decides the frame rate, not the number of objects */
export enum Look {
	/** Physically based materials, real spotlights and shadows: for laptops and strong TVs */
	Rich = 'rich',
	/** Simple cartoon shading, light pools painted on the floor and a soft blob instead of shadows */
	Cartoon = 'cartoon',
}

export interface QualitySettings {
	/** Most device pixels per CSS pixel; below 1 renders smaller and lets the TV scale it up */
	pixelRatio: number
	look: Look
	shadows: boolean
}

// Never above 1: a TV that reports a pixel ratio of 2 would otherwise draw four times the pixels
export const SETTINGS: Record<Quality, QualitySettings> = {
	[Quality.High]: { pixelRatio: 1, look: Look.Rich, shadows: true },
	[Quality.Medium]: { pixelRatio: 1, look: Look.Cartoon, shadows: false },
	[Quality.Low]: { pixelRatio: 0.6, look: Look.Cartoon, shadows: false },
}

const ORDER = [Quality.High, Quality.Medium, Quality.Low]

export interface DeviceCaps {
	webgl2: boolean
	maxTextureSize: number
	/** `navigator.deviceMemory`, in GB, when the browser tells */
	memoryGb?: number
	/** `navigator.hardwareConcurrency`, when the browser tells */
	cores?: number
}

/** A first guess only: the frame rate has the last word */
export function initialQuality(caps: DeviceCaps): Quality {
	if (caps.memoryGb !== undefined && caps.memoryGb <= 1) return Quality.Low
	if (!caps.webgl2 || caps.maxTextureSize < 8192) return Quality.Medium
	if (caps.cores !== undefined && caps.cores <= 2) return Quality.Medium
	return Quality.High
}

const WINDOW_MS = 2000
/** Below this the board stutters visibly */
const MIN_FPS = 40
/** Slow windows in a row before dropping: one alone is usually a hiccup (a tab loading, a GC pause) */
const SLOW_WINDOWS = 2

export class FrameWatch {
	fps = 0
	private start: number | undefined
	private frames = 0
	private slow = 0

	/** `auto` false: a quality picked by hand, which the watch only measures */
	constructor(public quality: Quality, private auto = true) {}

	/** Call once per drawn frame; returns the new quality when it has just dropped */
	frame(now: number): Quality | undefined {
		if (this.start === undefined) {
			this.start = now
			return undefined
		}
		this.frames++
		const elapsed = now - this.start
		if (elapsed < WINDOW_MS) return undefined
		this.fps = Math.round((this.frames * 1000) / elapsed)
		this.start = now
		this.frames = 0
		this.slow = this.fps < MIN_FPS ? this.slow + 1 : 0
		if (!this.auto || this.slow < SLOW_WINDOWS || this.quality === Quality.Low) return undefined
		this.slow = 0
		this.quality = ORDER[ORDER.indexOf(this.quality) + 1]
		return this.quality
	}
}

/** Drawing resolutions the remote steps through, in device pixels per CSS pixel */
const SHARPNESS_STEPS = [0.5, 0.6, 0.75, 1, 1.25, 1.5, 2]

/**
 * The next drawing resolution, sharper (1) or softer (-1). Never past the pixels the screen really
 * has: many TV browsers lay the page out at 960×540 and report 2 (or more) device pixels per CSS pixel.
 */
export function stepSharpness(current: number, direction: 1 | -1, devicePixels: number) {
	const most = Math.max(1, devicePixels)
	const steps = SHARPNESS_STEPS.filter((step) => step <= most)
	const next = direction === 1 ? steps.find((step) => step > current) : [...steps].reverse().find((step) => step < current)
	return next ?? (direction === 1 ? Math.min(current, steps.at(-1)!) : steps[0])
}
