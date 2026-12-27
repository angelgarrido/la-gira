import { describe, expect, it } from 'vitest'
import { TIMELINE_SONGS, decadeLabel, gapLyrics, makeQuestion, pickTimeline, recitalLines } from '../quiz'
import type { Track } from '../types'
import { seeded } from './helpers'

const track = (id: number, title: string, artist: string, album: string, year?: number): Track => ({ id, title, artist, album, cover: '', artistPicture: '', preview: '', year })
const SONG = track(1, 'Noche de Verbena', 'Los Figurantes', 'Fiestas Mayores', 1987)
const OTHER = track(2, 'Radio Pirata', 'Banda Ancha', 'Onda Corta', 2004)

describe('decade labels', () => {
	it.each([[1987, 'Los 80'], [1990, 'Los 90'], [2004, 'Los 2000'], [2019, 'Los 2010']])('%i is %s', (year, label) => {
		expect(decadeLabel(year)).toBe(label)
	})
})

describe('quiz questions', () => {
	it('builds every kind of question from the track data, each with its right answer', () => {
		const seen = new Map<string, string>()
		for (const roll of [0.1, 0.3, 0.6, 0.9]) {
			const question = makeQuestion(SONG, [SONG, OTHER], () => roll)
			seen.set(question.text, question.answer)
		}
		expect(seen.get('¿Quién canta «Noche de Verbena»?')).toBe('Los Figurantes')
		expect(seen.get('¿En qué disco sale «Noche de Verbena», de Los Figurantes?')).toBe('Fiestas Mayores')
		expect(seen.get('¿De qué década es «Noche de Verbena», de Los Figurantes?')).toBe('Los 80 (1987)')
		expect(seen.get('¿Cuál es más antigua: «Noche de Verbena» (Los Figurantes) o «Radio Pirata» (Banda Ancha)?')).toBe('«Noche de Verbena» (1987)')
		expect(seen.size).toBe(4)
	})

	it('never asks about the year or the album when it cannot know the answer', () => {
		const bare = track(3, 'Mar de Fondo', 'Carmen Voltios', 'Mar de Fondo')
		for (let seed = 1; seed <= 30; seed++) {
			expect(makeQuestion(bare, [OTHER], seeded(seed))).toEqual({ text: '¿Quién canta «Mar de Fondo»?', answer: 'Carmen Voltios' })
		}
	})
})

describe('lyric gaps', () => {
	const LINES = ['Camino despacio por la avenida vacía', '', 'Cuento las farolas hasta llegar a tu portal', 'Oh', 'Suena una guitarra detrás de la ventana',
		'Nadie me espera pero sigo bailando', 'Guardo en el bolsillo una canción sin terminar']

	it('hides whole words with dots and keeps the rest readable', () => {
		const gap = gapLyrics(LINES, seeded(5))!
		expect(gap.full).toHaveLength(4)
		expect(gap.gapped).toHaveLength(4)
		gap.gapped.forEach((line, i) => {
			const fullWords = gap.full[i].split(' ')
			const words = line.split(' ')
			expect(words).toHaveLength(fullWords.length)
			expect(line).toContain('·')
			words.forEach((word, k) => {
				if (word.includes('·')) expect(word).toHaveLength(fullWords[k].length)
				else expect(word).toBe(fullWords[k])
			})
		})
	})

	it('skips blank and very short lines, and gives up on a song that is too short', () => {
		const gap = gapLyrics(LINES, seeded(9))!
		expect(gap.full.every((line) => line.length > 8)).toBe(true)
		expect(gapLyrics(['La la la', 'Oh oh', 'Una sola línea que sí vale'], seeded(1))).toBeNull()
	})

	it('gives the opening lines to recite, or nothing when there are too few', () => {
		expect(recitalLines(LINES, 4)).toEqual([LINES[0], LINES[2], LINES[4], LINES[5]])
		expect(recitalLines(LINES, 6)).toBeNull()
	})
})

describe('timeline', () => {
	const years = [2004, 1987, 1999, 1971, 2015]
	const tracks = years.map((year, i) => track(i + 1, `Canción ${i + 1}`, 'Artista', 'Disco', year))

	it('shows four songs with different years in a shuffled order, and orders them oldest first', () => {
		const timeline = pickTimeline(tracks, seeded(4))!
		expect(timeline.shown).toHaveLength(TIMELINE_SONGS)
		expect(new Set(timeline.shown.map((t) => t.year)).size).toBe(TIMELINE_SONGS)
		expect([...timeline.ordered].sort((a, b) => a.id - b.id)).toEqual([...timeline.shown].sort((a, b) => a.id - b.id))
		const orderedYears = timeline.ordered.map((t) => t.year!)
		expect(orderedYears).toEqual([...orderedYears].sort((a, b) => a - b))
	})

	it('does not always show the songs already in order', () => {
		const orders = new Set(Array.from({ length: 20 }, (_, seed) => pickTimeline(tracks, seeded(seed + 1))!.shown.map((t) => t.id).join()))
		expect(orders.size).toBeGreaterThan(1)
	})

	it.each([
		['fewer than four songs', tracks.slice(0, 3)],
		['songs without a year', tracks.map((t) => ({ ...t, year: undefined }))],
		['four songs but two from the same year', [...tracks.slice(0, 3), { ...tracks[3], year: 2004 }]],
	])('gives up with %s', (_name, given) => {
		expect(pickTimeline(given, seeded(1))).toBeNull()
	})
})
