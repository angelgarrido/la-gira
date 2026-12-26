import { describe, expect, it } from 'vitest'
import { decadeLabel, gapLyrics, makeQuestion, recitalLines } from '../quiz'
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
