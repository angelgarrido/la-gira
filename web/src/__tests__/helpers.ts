// Shared test tools: repeatable randomness and a clock the test moves by hand.

/** Deterministic random so every test is repeatable */
export function seeded(seed: number) {
	// Scramble first: neighbouring seeds would otherwise start with almost the same number
	seed = (seed * 2654435761) % 4294967296
	return () => {
		seed = (seed * 1664525 + 1013904223) % 4294967296
		return seed / 4294967296
	}
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

/** A clock that only moves when the test says so: `sleep` resolves when time reaches it */
export function manualClock() {
	let now = 1_000_000
	let timers: { at: number; wake: () => void }[] = []
	return {
		now: () => now,
		sleep: (ms: number) => new Promise<void>((wake) => { timers.push({ at: now + ms, wake }) }),
		async advance(ms: number) {
			const target = now + ms
			await flush()
			for (;;) {
				const due = timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0]
				if (!due) break
				timers = timers.filter((timer) => timer !== due)
				now = due.at
				due.wake()
				await flush()
			}
			now = target
			await flush()
		},
	}
}
