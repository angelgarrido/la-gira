// Questions and lyric gaps built from plain track data, with no network and no LLM.
// The LLM question bank will plug in here later; until then the quiz lives off metadata.
import type { Track } from './types'

export interface Question {
	text: string
	answer: string
}

export const decadeLabel = (year: number) => {
	const decade = Math.floor(year / 10) * 10
	return decade >= 2000 ? `Los ${decade}` : `Los ${decade % 100}`
}

const pick = <T>(items: T[], random: () => number) => items[Math.floor(random() * items.length)]
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** One question about `track`. `others` feeds the comparison question when years are known. */
export function makeQuestion(track: Track, others: Track[], random: () => number): Question {
	const options: Question[] = [{ text: `¿Quién canta «${track.title}»?`, answer: track.artist }]
	if (track.album && !sameText(track.album, track.title)) {
		options.push({ text: `¿En qué disco sale «${track.title}», de ${track.artist}?`, answer: track.album })
	}
	if (track.year) {
		options.push({ text: `¿De qué década es «${track.title}», de ${track.artist}?`, answer: `${decadeLabel(track.year)} (${track.year})` })
		const rival = others.find((other) => other.id !== track.id && other.year && other.year !== track.year)
		if (rival?.year) {
			const older = track.year < rival.year ? track : rival
			options.push({
				text: `¿Cuál es más antigua: «${track.title}» (${track.artist}) o «${rival.title}» (${rival.artist})?`,
				answer: `«${older.title}» (${older.year})`,
			})
		}
	}
	return pick(options, random)
}

const GAP_LINES = 4
const MIN_WORD = 4
const GAP = '·'

/** Replaces the letters of a word with dots, keeping punctuation so the line still reads */
const hide = (word: string) => word.replace(/[\p{L}\p{N}]/gu, GAP)
const isHideable = (word: string) => (word.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= MIN_WORD

function gapLine(line: string, random: () => number): string {
	const words = line.split(' ')
	const hideable = words.map((word, i) => (isHideable(word) ? i : -1)).filter((i) => i >= 0)
	if (!hideable.length) return line
	// About half of the long words, and always at least one
	const chosen = new Set(hideable.filter(() => random() < 0.5))
	if (!chosen.size) chosen.add(pick(hideable, random))
	return words.map((word, i) => (chosen.has(i) ? hide(word) : word)).join(' ')
}

/** A few consecutive lines of a song with words missing, plus the same lines complete */
export function gapLyrics(lines: string[], random: () => number): { gapped: string[]; full: string[] } | null {
	const clean = lines.map((line) => line.trim()).filter((line) => line.length > 8)
	if (clean.length < GAP_LINES) return null
	const start = Math.floor(random() * (clean.length - GAP_LINES + 1))
	const full = clean.slice(start, start + GAP_LINES)
	return { gapped: full.map((line) => gapLine(line, random)), full }
}

/** The opening lines of a song, for the player who has to recite it */
export function recitalLines(lines: string[], count = 6): string[] | null {
	const clean = lines.map((line) => line.trim()).filter((line) => line.length > 8)
	return clean.length >= count ? clean.slice(0, count) : null
}
