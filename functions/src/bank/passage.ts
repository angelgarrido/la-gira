// Lyric passages for «letra» (#31): code finds the chorus and the opening stanza, the LLM only
// chooses which candidate and what to hide, by position, and code checks that choice against the
// original. The model never writes lyrics, so it can't invent any.
// See docs/design/question-bank.md → "Lyric passages".
import { normaliseText } from './keys.js'

export const MAX_PASSAGE_LINES = 4
const MIN_PASSAGE_LINES = 2
const MAX_CANDIDATES = 3
/** Lines with fewer letters than this ("(oh)", "¡Eh!") are fillers, not lyrics */
const MIN_LINE_LETTERS = 5
/** A hidden word needs a few letters for anyone to guess it */
const MIN_GAP_LETTERS = 3
const GAP = '·'

export enum GapKind {
	/** Two words hidden */
	Words = 'words',
	/** One whole line hidden */
	Line = 'line',
}

export type Gap = { kind: GapKind.Words; line: number; words: [number, number] } | { kind: GapKind.Line; line: number }

export interface Candidate {
	/**
	 * Index in the original lyrics of the passage's first line. Not a range: blank lines, tags
	 * and fillers inside the passage were skipped, so `start + lines.length` is not its end.
	 */
	start: number
	lines: string[]
	/** Times the passage appears in the song; 1 for the opening stanza */
	repeats: number
}

export interface Passage {
	start: number
	lines: string[]
	gap: Gap
}

interface Line {
	text: string
	key: string
	/** Index in the original lyrics */
	at: number
	/** First line after a blank one (or the very first) */
	opensStanza: boolean
}

const letters = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
const isTag = (text: string) => /^\[.*\]$/.test(text)

function cleanLines(lyrics: string[]): Line[] {
	const lines: Line[] = []
	let afterBlank = true
	lyrics.forEach((raw, at) => {
		const text = raw.trim().replace(/\s+/g, ' ')
		if (!text) {
			afterBlank = true
			return
		}
		if (isTag(text) || letters(text) < MIN_LINE_LETTERS) return
		lines.push({ text, key: normaliseText(text), at, opensStanza: afterBlank })
		afterBlank = false
	})
	return lines
}

/** How many times the block starting at each index appears, without overlaps */
function repeatedBlocks(lines: Line[], length: number): Map<string, number[]> {
	const starts = new Map<string, number[]>()
	for (let i = 0; i + length <= lines.length; i++) {
		const block = lines.slice(i, i + length)
		// A passage stays inside one stanza: across a blank line it would join two different parts
		if (block.slice(1).some((line) => line.opensStanza)) continue
		const key = block.map((line) => line.key).join('\n')
		const found = starts.get(key) ?? []
		if (!found.length || i >= found[found.length - 1] + length) found.push(i)
		starts.set(key, found)
	}
	return starts
}

/** Up to three passages worth singing: the most repeated blocks (the chorus) first, then the opening stanza */
export function findCandidates(lyrics: string[]): Candidate[] {
	const lines = cleanLines(lyrics)
	if (lines.length < MIN_PASSAGE_LINES) return []

	const repeated: { first: number; length: number; repeats: number }[] = []
	for (let length = MAX_PASSAGE_LINES; length >= MIN_PASSAGE_LINES; length--) {
		for (const starts of repeatedBlocks(lines, length).values()) {
			if (starts.length >= 2) repeated.push({ first: starts[0], length, repeats: starts.length })
		}
	}
	// The longest repeated block first: a chorus beats a hook that repeats inside it, which would
	// count more repeats. Between equals, the more repeated one, then the earlier one.
	repeated.sort((a, b) => b.length - a.length || b.repeats - a.repeats || a.first - b.first)

	const chosen: { candidate: Candidate; keys: string[] }[] = []
	for (const block of repeated) {
		if (chosen.length >= MAX_CANDIDATES - 1) break // leave room for the opening stanza
		const part = lines.slice(block.first, block.first + block.length)
		const keys = part.map((line) => line.key)
		// Candidates share no lines: a chorus longer than four lines would otherwise come back as
		// several windows shifted by one line, and a piece of the chorus as a second candidate
		if (chosen.some((other) => keys.some((key) => other.keys.includes(key)))) continue
		chosen.push({ candidate: { start: part[0].at, lines: part.map((line) => line.text), repeats: block.repeats }, keys })
	}

	const opening = openingStanza(lines)
	const insideChosen = (key: string) => chosen.some((other) => other.keys.includes(key))
	if (opening.length >= MIN_PASSAGE_LINES && !opening.some((line) => insideChosen(line.key))) {
		chosen.push({ candidate: { start: opening[0].at, lines: opening.map((line) => line.text), repeats: 1 }, keys: opening.map((line) => line.key) })
	}
	return chosen.map(({ candidate }) => candidate)
}

/** The lines up to the first blank line, at most four */
function openingStanza(lines: Line[]): Line[] {
	const stanza: Line[] = []
	for (const line of lines) {
		if (stanza.length && line.opensStanza) break
		stanza.push(line)
		if (stanza.length === MAX_PASSAGE_LINES) break
	}
	return stanza
}

export type ChoiceResult = { ok: true; passage: Passage } | { ok: false; error: string }

const isIndex = (value: unknown, length: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < length
/** The words of a passage line, numbered as the gaps count them; the prompt must number them the same way */
export const passageWords = (line: string) => line.split(' ')

/** Checks the LLM's choice ({ candidate, gap }) against the candidates it was given */
export function applyChoice(candidates: Candidate[], choice: unknown): ChoiceResult {
	const fail = (error: string): ChoiceResult => ({ ok: false, error })
	if (!choice || typeof choice !== 'object') return fail('not a choice')
	const { candidate: index, gap } = choice as { candidate?: unknown; gap?: { kind?: unknown; line?: unknown; words?: unknown } }
	if (!isIndex(index, candidates.length)) return fail(`no candidate ${String(index)}`)
	const candidate = candidates[index]
	if (!gap || (gap.kind !== GapKind.Words && gap.kind !== GapKind.Line)) return fail('unknown gap kind')
	if (!isIndex(gap.line, candidate.lines.length)) return fail(`no line ${String(gap.line)} in the passage`)
	const line = gap.line
	const passage = { start: candidate.start, lines: candidate.lines }

	if (gap.kind === GapKind.Line) return { ok: true, passage: { ...passage, gap: { kind: GapKind.Line, line } } }

	if (!Array.isArray(gap.words) || gap.words.length !== 2) return fail('a words gap hides exactly two words')
	if (gap.words[0] === gap.words[1]) return fail('a words gap hides two different words')
	const tokens = passageWords(candidate.lines[line])
	for (const word of gap.words) {
		if (!isIndex(word, tokens.length)) return fail(`no word ${String(word)} in line ${line}`)
		if (letters(tokens[word]) < MIN_GAP_LETTERS) return fail(`word ${word} in line ${line} is too short to guess`)
	}
	const [a, b] = [...(gap.words as number[])].sort((x, y) => x - y)
	return { ok: true, passage: { ...passage, gap: { kind: GapKind.Words, line, words: [a, b] } } }
}

/** Letters become dots; spaces and punctuation stay, so the line still reads */
const hide = (text: string) => text.replace(/[\p{L}\p{N}]/gu, GAP)

/** The passage as the players see it */
export function gappedLines({ lines, gap }: Passage): string[] {
	return lines.map((line, i) => {
		if (i !== gap.line) return line
		if (gap.kind === GapKind.Line) return hide(line)
		return passageWords(line).map((word, w) => (gap.words.includes(w) ? hide(word) : word)).join(' ')
	})
}
