// Sound on the host screen: plays the first seconds of a preview clip. In demo mode the
// "songs" are short synthesised melodies, so the game can be tried with no network.

let current: HTMLAudioElement | null = null
let stopTimer = 0
let audioContext: AudioContext | null = null

function stop() {
	clearTimeout(stopTimer)
	current?.pause()
	current = null
}

/** A different little tune for each demo track, built from its number */
function playTone(seed: number, seconds: number) {
	audioContext ??= new AudioContext()
	const scale = [262, 294, 330, 392, 440, 523, 587, 659]
	const noteSeconds = 0.25
	const start = audioContext.currentTime
	for (let i = 0; i < Math.ceil(seconds / noteSeconds); i++) {
		const oscillator = audioContext.createOscillator()
		const gain = audioContext.createGain()
		oscillator.type = 'triangle'
		oscillator.frequency.value = scale[(seed * 3 + i * (1 + (seed % 4)) + i * i) % scale.length]
		gain.gain.setValueAtTime(0.18, start + i * noteSeconds)
		gain.gain.exponentialRampToValueAtTime(0.001, start + (i + 0.9) * noteSeconds)
		oscillator.connect(gain).connect(audioContext.destination)
		oscillator.start(start + i * noteSeconds)
		oscillator.stop(Math.min(start + seconds, start + (i + 1) * noteSeconds))
	}
}

export function playClip(url: string, seconds: number) {
	stop()
	if (url.startsWith('demo:tone:')) return playTone(Number(url.split(':')[2]), seconds)
	if (!url) return
	const audio = new Audio(url)
	current = audio
	// Browsers may refuse sound before the first tap on the page; the game simply stays silent then
	void audio.play().catch(() => {})
	stopTimer = window.setTimeout(() => { if (current === audio) stop() }, seconds * 1000)
}

const BLIPS = {
	hop: { from: 520, to: 760, seconds: 0.07, gain: 0.08 },
	land: { from: 760, to: 1180, seconds: 0.16, gain: 0.12 },
	dice: { from: 260, to: 180, seconds: 0.5, gain: 0.1 },
} as const

/** Board sounds: a tick per hop, a ding on landing and a rattle for the dice */
export function playBlip(kind: keyof typeof BLIPS) {
	try {
		audioContext ??= new AudioContext()
	} catch {
		return // no sound on this device; the game goes on in silence
	}
	const blip = BLIPS[kind]
	const start = audioContext.currentTime
	const oscillator = audioContext.createOscillator()
	const gain = audioContext.createGain()
	oscillator.type = kind === 'dice' ? 'square' : 'triangle'
	oscillator.frequency.setValueAtTime(blip.from, start)
	oscillator.frequency.exponentialRampToValueAtTime(blip.to, start + blip.seconds)
	gain.gain.setValueAtTime(blip.gain, start)
	gain.gain.exponentialRampToValueAtTime(0.001, start + blip.seconds)
	if (kind === 'dice') {
		// A fast tremolo turns the tone into a rattle
		const rattle = audioContext.createOscillator()
		const depth = audioContext.createGain()
		rattle.frequency.value = 22
		depth.gain.value = blip.gain
		rattle.connect(depth).connect(gain.gain)
		rattle.start(start)
		rattle.stop(start + blip.seconds)
	}
	oscillator.connect(gain).connect(audioContext.destination)
	oscillator.start(start)
	oscillator.stop(start + blip.seconds)
}
