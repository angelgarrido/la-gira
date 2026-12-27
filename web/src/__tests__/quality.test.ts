import { describe, expect, it } from 'vitest'
import { FrameWatch, Look, Quality, SETTINGS, initialQuality } from '../tv3d/quality'

/** Feeds the watch one frame every `1000 / fps` ms for `seconds`, starting at `from`; returns the time reached */
function run(watch: FrameWatch, fps: number, seconds: number, from = 0) {
	const step = 1000 / fps
	let now = from
	for (; now < from + seconds * 1000; now += step) watch.frame(now)
	return now
}

describe('first guess from what the device says', () => {
	it.each([
		['WebGL 2 with big textures', { webgl2: true, maxTextureSize: 16384 }, Quality.High],
		['WebGL 2 with small textures', { webgl2: true, maxTextureSize: 4096 }, Quality.Medium],
		['only WebGL 1', { webgl2: false, maxTextureSize: 16384 }, Quality.Medium],
		['little memory', { webgl2: true, maxTextureSize: 16384, memoryGb: 1 }, Quality.Low],
		['few cores', { webgl2: true, maxTextureSize: 16384, cores: 2 }, Quality.Medium],
	])('%s', (_name, caps, expected) => {
		expect(initialQuality(caps)).toBe(expected)
	})
})

describe('dropping effects on a slow screen', () => {
	it('keeps the quality while it runs smoothly', () => {
		const watch = new FrameWatch(Quality.High)
		run(watch, 60, 10)
		expect(watch.quality).toBe(Quality.High)
		expect(watch.fps).toBe(60)
	})

	it('drops one level after two slow windows in a row', () => {
		const watch = new FrameWatch(Quality.High)
		run(watch, 25, 4.1)
		expect(watch.quality).toBe(Quality.Medium)
	})

	it('a single hiccup is not enough', () => {
		const watch = new FrameWatch(Quality.High)
		let now = run(watch, 60, 2)
		now = run(watch, 20, 2, now)
		run(watch, 60, 6, now)
		expect(watch.quality).toBe(Quality.High)
	})

	it('goes down to low and no further', () => {
		const watch = new FrameWatch(Quality.High)
		run(watch, 10, 30)
		expect(watch.quality).toBe(Quality.Low)
	})

	it('never climbs back on its own, so the picture does not flicker between levels', () => {
		const watch = new FrameWatch(Quality.High)
		const now = run(watch, 25, 4.1)
		run(watch, 60, 20, now)
		expect(watch.quality).toBe(Quality.Medium)
	})

	it('reports the change once, when it happens', () => {
		const watch = new FrameWatch(Quality.High)
		const changes: Quality[] = []
		for (let now = 0; now < 4100; now += 40) {
			const changed = watch.frame(now)
			if (changed) changes.push(changed)
		}
		expect(changes).toEqual([Quality.Medium])
	})

	it('a fixed quality chosen by hand is never changed', () => {
		const watch = new FrameWatch(Quality.High, false)
		run(watch, 10, 30)
		expect(watch.quality).toBe(Quality.High)
	})
})

describe('what each level draws', () => {
	// A TV measured 4 fps at twice its resolution and 50 at 0.6: pixels cost the most there
	it('no level draws more pixels than the screen has', () => {
		for (const quality of Object.values(Quality)) expect(SETTINGS[quality].pixelRatio).toBeLessThanOrEqual(1)
	})

	it('only high pays for real lights and shadows; the others use the cheap cartoon look', () => {
		expect(SETTINGS[Quality.High]).toMatchObject({ look: Look.Rich, shadows: true })
		for (const quality of [Quality.Medium, Quality.Low]) expect(SETTINGS[quality]).toMatchObject({ look: Look.Cartoon, shadows: false })
	})
})
