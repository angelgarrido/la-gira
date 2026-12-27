import { describe, expect, it } from 'vitest'
import { GapKind, MAX_PASSAGE_LINES, applyChoice, findCandidates, gappedLines, passageWords } from '../passage.js'

// Made-up lyrics: a verse, a four-line chorus sung three times, a bridge
const CHORUS = ['Bailando en la playa toda la noche', 'con la luna mirando desde el mar', 'Bailando en la playa hasta el día', 'y nadie nos va a parar']
const SONG = [
	'Llegué a la ciudad sin nada en la mano', 'buscando una canción que no sabía', '',
	...CHORUS, '',
	'Las calles me cuentan otra historia', 'el viento me trae tu voz', '',
	...CHORUS, '',
	'Y cuando todo se apaga', 'solo queda este son', '',
	...CHORUS,
]

describe('findCandidates', () => {
	it('puts the chorus first, with how many times it repeats', () => {
		const [first] = findCandidates(SONG)
		expect(first).toEqual({ start: 3, lines: CHORUS, repeats: 3 })
	})

	it('never returns more than three candidates, nor a passage longer than four lines or shorter than two', () => {
		const candidates = findCandidates(SONG)
		expect(candidates.length).toBeLessThanOrEqual(3)
		for (const candidate of candidates) {
			expect(candidate.lines.length).toBeLessThanOrEqual(MAX_PASSAGE_LINES)
			expect(candidate.lines.length).toBeGreaterThanOrEqual(2)
		}
	})

	it('does not offer a piece of the chorus again as another candidate', () => {
		const candidates = findCandidates(SONG)
		const pieces = candidates.slice(1).filter((candidate) => candidate.lines.every((line) => CHORUS.includes(line)))
		expect(pieces).toEqual([])
	})

	it('offers the opening stanza too, as the other well-known passage', () => {
		expect(findCandidates(SONG)).toContainEqual({ start: 0, lines: SONG.slice(0, 2), repeats: 1 })
	})

	it('never offers two candidates that share a line, so a long chorus is not repeated as shifted windows', () => {
		const long = ['uno canta en la calle', 'dos bailan en la plaza', 'tres miran desde el balcón', 'cuatro cierran la puerta', 'cinco apagan la luz', 'seis duermen hasta tarde']
		const lyrics = ['verso de entrada aquí', 'otra línea de entrada', '', ...long, '', 'un verso por el medio', 'que no se repite nunca', '', ...long]
		const candidates = findCandidates(lyrics)
		expect(candidates[0]).toEqual({ start: 3, lines: long.slice(0, 4), repeats: 2 })
		const all = candidates.flatMap((candidate) => candidate.lines)
		expect(new Set(all).size).toBe(all.length)
	})

	it('matches repeats however they are capitalised or punctuated', () => {
		const lyrics = ['Primera línea de verso', 'Oh oh, mi amor', 'no te vayas nunca', 'Otra línea distinta', 'oh oh mi amor!', 'No te vayas nunca']
		expect(findCandidates(lyrics)[0]).toEqual({ start: 1, lines: ['Oh oh, mi amor', 'no te vayas nunca'], repeats: 2 })
	})

	it('falls back to the opening lines when nothing repeats', () => {
		const lyrics = ['uno dos tres cuatro', 'cinco seis siete', 'ocho nueve diez', 'once doce trece', 'catorce quince']
		expect(findCandidates(lyrics)).toEqual([{ start: 0, lines: lyrics.slice(0, 4), repeats: 1 }])
	})

	it('ignores section tags and very short lines', () => {
		const lyrics = ['[Estribillo]', 'Bailando en la playa', 'toda la noche', '(oh)', '[Verso 2]', 'otra cosa aquí dentro', '[Estribillo]', 'Bailando en la playa', 'toda la noche']
		expect(findCandidates(lyrics)[0]).toEqual({ start: 1, lines: ['Bailando en la playa', 'toda la noche'], repeats: 2 })
	})

	it('does not offer an opening stanza that runs into the chorus', () => {
		const chorus = ['bailando en la playa', 'con la luna en el mar', 'nadie nos va a parar', 'hasta que salga el sol']
		const lyrics = ['empieza la canción aquí', ...chorus, 'un verso por el medio', 'que nunca se repite', ...chorus]
		const candidates = findCandidates(lyrics)
		expect(candidates).toEqual([{ start: 1, lines: chorus, repeats: 2 }])
	})

	it('prefers the whole chorus to a shorter hook that repeats inside it', () => {
		const hook = ['dame tu amor esta noche', 'no me digas que no']
		const chorus = [...hook, ...hook]
		const lyrics = ['primer verso de la canción', 'segunda línea del verso', '', ...chorus, '', 'otro verso distinto aquí', 'y otra línea más', '', ...chorus]
		expect(findCandidates(lyrics)[0]).toEqual({ start: 3, lines: chorus, repeats: 2 })
	})

	it('prefers the longer block between two that repeat, then the earlier one', () => {
		const a = ['uno canta en la calle', 'dos bailan en la plaza']
		const b = ['tres miran desde el balcón', 'cuatro cierran la puerta', 'cinco apagan la luz']
		const lyrics = ['entrada de la canción aquí', '', ...a, '', ...b, '', ...a, '', ...b]
		const candidates = findCandidates(lyrics)
		expect(candidates.slice(0, 2)).toEqual([{ start: 5, lines: b, repeats: 2 }, { start: 2, lines: a, repeats: 2 }])
	})

	it('counts repeats without overlapping: a line sung four times in a row is a two-line block twice', () => {
		const lyrics = ['otra línea distinta', '', 'oh oh oh mi amor', 'oh oh oh mi amor', 'oh oh oh mi amor', 'oh oh oh mi amor']
		expect(findCandidates(lyrics)[0]).toEqual({ start: 2, lines: ['oh oh oh mi amor', 'oh oh oh mi amor'], repeats: 2 })
	})

	it('offers at most two repeated blocks and the opening stanza', () => {
		const block = (n: string) => [`${n} primera línea del bloque`, `${n} segunda línea del bloque`]
		const lyrics = ['la entrada de la canción', 'sigue la entrada aquí', '', ...block('a'), '', ...block('b'), '', ...block('c'), '', ...block('a'), '', ...block('b'), '', ...block('c')]
		const candidates = findCandidates(lyrics)
		expect(candidates).toHaveLength(3)
		expect(candidates.filter((candidate) => candidate.repeats > 1)).toHaveLength(2)
		expect(candidates[2]).toEqual({ start: 0, lines: ['la entrada de la canción', 'sigue la entrada aquí'], repeats: 1 })
	})

	it('offers no opening stanza of a single line', () => {
		const lyrics = ['una sola línea de entrada', '', 'uno canta en la calle', 'dos bailan en la plaza', '', 'uno canta en la calle', 'dos bailan en la plaza']
		expect(findCandidates(lyrics)).toEqual([{ start: 2, lines: ['uno canta en la calle', 'dos bailan en la plaza'], repeats: 2 }])
	})

	it('returns nothing for lyrics too short to play with', () => {
		expect(findCandidates(['una sola línea'])).toEqual([])
		expect(findCandidates([])).toEqual([])
	})
})

describe('applyChoice', () => {
	const candidates = findCandidates(SONG)

	it('hides two words by their position', () => {
		const result = applyChoice(candidates, { candidate: 0, gap: { kind: GapKind.Words, line: 1, words: [2, 4] } })
		expect(result).toEqual({ ok: true, passage: { start: 3, lines: CHORUS, gap: { kind: GapKind.Words, line: 1, words: [2, 4] } } })
		if (!result.ok) throw new Error('expected a passage')
		expect(gappedLines(result.passage)).toEqual([CHORUS[0], 'con la ···· mirando ····· el mar', CHORUS[2], CHORUS[3]])
	})

	it('hides a whole line', () => {
		const result = applyChoice(candidates, { candidate: 0, gap: { kind: GapKind.Line, line: 3 } })
		if (!result.ok) throw new Error('expected a passage')
		expect(gappedLines(result.passage)).toEqual([CHORUS[0], CHORUS[1], CHORUS[2], '· ····· ··· ·· · ·····'])
	})

	it('keeps punctuation next to a hidden word', () => {
		const lyrics = ['Ay, corazón, no me dejes así', 'que sin ti no sé vivir', 'Ay, corazón, no me dejes así', 'que sin ti no sé vivir']
		const result = applyChoice(findCandidates(lyrics), { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [1, 5] } })
		if (!result.ok) throw new Error('expected a passage')
		expect(gappedLines(result.passage)[0]).toBe('Ay, ·······, no me dejes ···')
	})

	it('sorts the word positions it is given', () => {
		const result = applyChoice(candidates, { candidate: 0, gap: { kind: GapKind.Words, line: 1, words: [4, 2] } })
		expect(result.ok && result.passage.gap).toEqual({ kind: GapKind.Words, line: 1, words: [2, 4] })
	})

	it.each([
		['a candidate that does not exist', { candidate: 7, gap: { kind: GapKind.Line, line: 0 } }, 'no candidate 7'],
		['a line outside the passage', { candidate: 0, gap: { kind: GapKind.Line, line: 4 } }, 'no line 4 in the passage'],
		['one word', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [1] } }, 'exactly two words'],
		['three words', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [1, 2, 3] } }, 'exactly two words'],
		['the same word twice', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [2, 2] } }, 'two different words'],
		['a word outside the line', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [2, 9] } }, 'no word 9 in line 0'],
		['a negative position', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [-1, 2] } }, 'no word -1 in line 0'],
		['a word under three letters', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: [0, 1] } }, 'too short to guess'],
		['a token with no letters', { candidate: 0, gap: { kind: GapKind.Words, line: 1, words: [2, 3] } }, 'word 3 in line 1 is too short to guess'],
		['string positions', { candidate: '0', gap: { kind: GapKind.Line, line: 0 } }, 'no candidate 0'],
		['string word positions', { candidate: 0, gap: { kind: GapKind.Words, line: 0, words: ['2', '3'] } }, 'no word 2 in line 0'],
		['a line that is not a whole number', { candidate: 0, gap: { kind: GapKind.Line, line: 0.5 } }, 'no line 0.5'],
		['NaN', { candidate: Number.NaN, gap: { kind: GapKind.Line, line: 0 } }, 'no candidate NaN'],
		['no gap', { candidate: 0 }, 'unknown gap kind'],
		['a null gap', { candidate: 0, gap: null }, 'unknown gap kind'],
		['null', null, 'not a choice'],
		['an unknown kind', { candidate: 0, gap: { kind: 'letters', line: 0 } }, 'unknown gap kind'],
		['not an object', 'the chorus', 'not a choice'],
		['a position that is not a whole number', { candidate: 0.5, gap: { kind: GapKind.Line, line: 0 } }, 'no candidate 0.5'],
	])('refuses %s', (_name, choice, reason) => {
		const lyrics = ['a la playa toda la noche', 'con la luna - en el mar', 'a la playa toda la noche', 'con la luna - en el mar']
		const result = applyChoice(findCandidates(lyrics), choice)
		expect(result).toEqual({ ok: false, error: expect.stringContaining(reason) })
	})
})

describe('extra fields in the choice', () => {
	it('are ignored: the passage is rebuilt from the candidate, never from the choice', () => {
		const lyrics = ['a la playa toda la noche', 'con la luna en el mar', 'a la playa toda la noche', 'con la luna en el mar']
		const result = applyChoice(findCandidates(lyrics), { candidate: 0, lines: ['invented lyric'], gap: { kind: GapKind.Line, line: 1, words: [9, 9] } })
		expect(result).toEqual({ ok: true, passage: { start: 0, lines: ['a la playa toda la noche', 'con la luna en el mar'], gap: { kind: GapKind.Line, line: 1 } } })
	})
})

describe('passageWords', () => {
	it('numbers the words the way the gaps count them', () => {
		expect(passageWords('Ay, corazón, no me dejes así')).toEqual(['Ay,', 'corazón,', 'no', 'me', 'dejes', 'así'])
	})
})
