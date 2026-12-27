import { describe, expect, it } from 'vitest'
import { MAX_IMPORT_BYTES, parseImport } from '../import.js'
import { ArtistType, Difficulty, EntityKind, QuestionKind, RecordType, Topic } from '../model.js'

const artist = { v: 1, type: 'artist', ref: 'rosalia', name: 'Rosalía', country: 'ES', artistType: 'person', lang: 'es' }
const record = { v: 1, type: 'record', ref: 'rosalia/motomami', name: 'Motomami', artists: ['rosalia'], year: 2022, recordType: 'album' }
const song = { v: 1, type: 'song', ref: 'rosalia/despecha', name: 'Despechá', artists: ['rosalia'], records: ['rosalia/motomami'], year: 2022, lang: 'es' }
const question = {
	v: 1, type: 'question', about: 'rosalia/despecha', kind: 'choice', lang: 'es',
	text: '¿Dónde se grabó el videoclip de «Despechá»?', answer: 'Mallorca', options: ['Ibiza', 'Cádiz', 'Lanzarote'],
	topic: 'story', difficulty: 'medium', refersTo: '2022', timeSensitive: false, sources: ['https://hola.com/a'],
}
const file = (...lines: unknown[]) => lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')
const errorsOf = (...lines: unknown[]) => parseImport(file(...lines)).errors

describe('parseImport: a valid file', () => {
	it('reads artists, records, songs and questions with their links', () => {
		const result = parseImport(file(artist, record, song, question))
		expect(result.errors).toEqual([])
		expect(result.entities).toEqual([
			{ ref: 'rosalia', kind: EntityKind.Artist, name: 'Rosalía', country: 'ES', artistType: ArtistType.Person, lang: 'es', artists: [], records: [] },
			{ ref: 'rosalia/motomami', kind: EntityKind.Record, name: 'Motomami', year: 2022, recordType: RecordType.Album, artists: ['rosalia'], records: [] },
			{ ref: 'rosalia/despecha', kind: EntityKind.Song, name: 'Despechá', year: 2022, lang: 'es', artists: ['rosalia'], records: ['rosalia/motomami'] },
		])
		expect(result.questions).toEqual([{
			about: 'rosalia/despecha', kind: QuestionKind.Choice, lang: 'es', text: question.text, answer: 'Mallorca',
			options: ['Ibiza', 'Cádiz', 'Lanzarote'], topic: Topic.Story, difficulty: Difficulty.Medium, refersTo: '2022',
			timeSensitive: false, sources: ['https://hola.com/a'],
		}])
		expect(result.duplicates).toBe(0)
	})

	it('accepts lines in any order, blank lines and a meta line', () => {
		const result = parseImport(file(question, '', song, { v: 1, type: 'meta', source: 'batch 2027-01', model: 'some-model' }, record, artist))
		expect(result.errors).toEqual([])
		expect(result.meta).toEqual({ source: 'batch 2027-01', model: 'some-model' })
		expect(result.entities.map((entity) => entity.ref)).toEqual(['rosalia/despecha', 'rosalia/motomami', 'rosalia'])
	})

	it('accepts a file saved with a byte order mark', () => {
		expect(parseImport(`\uFEFF${file(artist)}`).errors).toEqual([])
	})

	it('accepts an uppercase MusicBrainz id and stores it lowercase', () => {
		const { entities, errors } = parseImport(file({ ...artist, mbid: 'A1B2C3D4-0000-4000-8000-00000000000A' }))
		expect(errors).toEqual([])
		expect(entities[0].mbid).toBe('a1b2c3d4-0000-4000-8000-00000000000a')
	})

	it('trims spaces around the sources', () => {
		const { questions } = parseImport(file(artist, { ...question, about: 'rosalia', sources: [' https://hola.com/a '] }))
		expect(questions[0].sources).toEqual(['https://hola.com/a'])
	})

	it('accepts a seed list with no questions', () => {
		const result = parseImport(file(artist, { ...song, records: undefined }))
		expect(result.errors).toEqual([])
		expect(result.questions).toEqual([])
		expect(result.entities).toHaveLength(2)
	})

	it('fills in defaults for the optional question fields', () => {
		const { questions, errors } = parseImport(file(artist, { v: 1, type: 'question', about: 'rosalia', kind: 'open', lang: 'es', text: '¿De dónde es?', answer: 'Sant Esteve Sesrovires', sources: ['https://es.wikipedia.org/wiki/Rosal%C3%ADa'] }))
		expect(errors).toEqual([])
		expect(questions[0]).toEqual({
			about: 'rosalia', kind: QuestionKind.Open, lang: 'es', text: '¿De dónde es?', answer: 'Sant Esteve Sesrovires', options: [],
			topic: Topic.Trivia, difficulty: Difficulty.Medium, timeSensitive: false, sources: ['https://es.wikipedia.org/wiki/Rosal%C3%ADa'],
		})
	})

	it('skips a question repeated in the file, however it is spelled, and counts it', () => {
		const again = { ...question, text: '¿DÓNDE se grabó el videoclip de «Despechá»? ' }
		const result = parseImport(file(artist, record, song, question, again))
		expect(result.errors).toEqual([])
		expect(result.questions).toHaveLength(1)
		expect(result.duplicates).toBe(1)
	})

	it.each([
		[QuestionKind.Number, '2022', []],
		[QuestionKind.TrueFalse, 'true', []],
		[QuestionKind.TrueFalse, 'false', []],
		[QuestionKind.Truths, 'La grabó en una semana', ['Es de Barcelona', 'Ganó un Grammy']],
	])('accepts a %s question with answer %s', (kind, answer, options) => {
		expect(errorsOf(artist, { ...question, about: 'rosalia', kind, answer, options })).toEqual([])
	})
})

describe('parseImport: refuses a bad file, with the line and the reason', () => {
	it.each([
		['not json', ['{oops'], 1, 'not valid JSON'],
		['not an object', ['[1,2]'], 1, 'not an object'],
		['wrong version', [{ ...artist, v: 2 }], 1, '"v" must be 1'],
		['unknown type', [{ ...artist, type: 'band' }], 1, 'unknown type "band"'],
		['missing name', [{ ...artist, name: '' }], 1, '"name" is required'],
		['missing ref', [{ ...artist, ref: undefined }], 1, '"ref" is required'],
		['ref defined twice', [artist, artist], 2, 'ref "rosalia" is already defined on line 1'],
		['unknown artistType', [{ ...artist, artistType: 'duo' }], 1, '"artistType" must be one of person, group'],
		['bad country', [{ ...artist, country: 'Spain' }], 1, '"country" must be a two-letter code'],
		['bad lang', [{ ...artist, lang: 'spanish' }], 1, '"lang" must be a two-letter code'],
		['bad mbid', [{ ...artist, mbid: '123' }], 1, '"mbid" must be a MusicBrainz id'],
		['record with no artists', [artist, { ...record, artists: [] }], 2, '"artists" needs at least one ref'],
		['record artist undefined', [{ ...record }], 1, 'ref "rosalia" is not defined'],
		['song record is an artist', [artist, { ...song, records: ['rosalia'] }], 2, 'ref "rosalia" is not a record'],
		['song artist is a song', [artist, record, song, { ...song, ref: 'x', artists: ['rosalia/despecha'] }], 4, 'ref "rosalia/despecha" is not an artist'],
		['bad year', [artist, { ...record, year: 22 }], 2, '"year" must be a year between 1900 and 2100'],
		['unknown recordType', [artist, { ...record, recordType: 'lp' }], 2, '"recordType" must be one of album, single, ep, compilation'],
		['question about nothing', [artist, { ...question, about: 'nobody' }], 2, 'ref "nobody" is not defined'],
		['unknown kind', [artist, { ...question, about: 'rosalia', kind: 'quiz' }], 2, '"kind" must be one of open, choice, number, true-false, truths'],
		['unknown topic', [artist, { ...question, about: 'rosalia', topic: 'drama' }], 2, '"topic" must be one of'],
		['unknown difficulty', [artist, { ...question, about: 'rosalia', difficulty: 'easy-peasy' }], 2, '"difficulty" must be one of easy, medium, hard'],
		['no sources', [artist, { ...question, about: 'rosalia', sources: [] }], 2, '"sources" needs at least one https URL'],
		['source not https', [artist, { ...question, about: 'rosalia', sources: ['http://hola.com/a'] }], 2, 'source "http://hola.com/a" is not an https URL'],
		['source not a url', [artist, { ...question, about: 'rosalia', sources: ['hola.com'] }], 2, 'source "hola.com" is not an https URL'],
		['choice with two options', [artist, { ...question, about: 'rosalia', options: ['a', 'b'] }], 2, 'a choice question needs exactly 3 wrong options'],
		['option equal to the answer', [artist, { ...question, about: 'rosalia', options: ['Mallorca', 'b', 'c'] }], 2, 'an option repeats the answer'],
		['truths with three options', [artist, { ...question, about: 'rosalia', kind: 'truths', options: ['a', 'b', 'c'] }], 2, 'a truths question needs exactly 2 true statements in "options"'],
		['number with text', [artist, { ...question, about: 'rosalia', kind: 'number', answer: 'dos mil', options: [] }], 2, 'a number question needs a number as its answer'],
		['true-false with yes', [artist, { ...question, about: 'rosalia', kind: 'true-false', answer: 'sí', options: [] }], 2, 'a true-false question needs "true" or "false" as its answer'],
		['text too long', [artist, { ...question, about: 'rosalia', text: 'x'.repeat(201) }], 2, '"text" is longer than 200 characters'],
		['answer too long', [artist, { ...question, about: 'rosalia', kind: 'open', options: [], answer: 'x'.repeat(81) }], 2, '"answer" is longer than 80 characters'],
		['option too long', [artist, { ...question, about: 'rosalia', options: ['x'.repeat(81), 'b', 'c'] }], 2, 'an option is longer than 80 characters'],
		['repeated options', [artist, { ...question, about: 'rosalia', options: ['Ibiza', 'ibiza', 'Cádiz'] }], 2, 'two options are the same'],
		['repeated truths', [artist, { ...question, about: 'rosalia', kind: 'truths', options: ['Es de Barcelona', 'Es de Barcelona'] }], 2, 'two options are the same'],
		['answer as a JSON number', [artist, { ...question, about: 'rosalia', kind: 'number', answer: 1975, options: [] }], 2, '"answer" must be text'],
		['number with a thousands separator', [artist, { ...question, about: 'rosalia', kind: 'number', answer: '1,000', options: [] }], 2, 'a number question needs a number as its answer'],
		['unknown field', [artist, { ...question, about: 'rosalia', optons: ['a'] }], 2, 'unknown field "optons"'],
		['unknown entity field', [{ ...artist, contry: 'ES' }], 1, 'unknown field "contry"'],
		['timeSensitive not boolean', [artist, { ...question, about: 'rosalia', timeSensitive: 'yes' }], 2, '"timeSensitive" must be true or false'],
	])('%s', (_name, lines, line, reason) => {
		const errors = errorsOf(...lines)
		expect(errors.length).toBeGreaterThan(0)
		expect(errors).toContainEqual({ line, message: expect.stringContaining(reason) })
	})

	it('reports a broken entity once, not again for every line that points to it', () => {
		const errors = errorsOf({ ...artist, mbid: '123' }, { ...question, about: 'rosalia' }, { ...question, about: 'rosalia', text: 'otra' }, { ...song, records: undefined })
		expect(errors).toEqual([{ line: 1, message: '"mbid" must be a MusicBrainz id' }])
	})

	it('reports a text that is too long even when the kind or the options are also wrong', () => {
		const errors = errorsOf(artist, { ...question, about: 'rosalia', kind: 'quiz', text: 'x'.repeat(201), options: 'a' })
		expect(errors.map((error) => error.message)).toEqual(expect.arrayContaining([
			expect.stringContaining('"kind" must be one of'), '"options" must be a list of texts', '"text" is longer than 200 characters',
		]))
	})

	it('keeps the ref errors that come after parse errors, up to the cap', () => {
		const errors = errorsOf('{oops', { ...question, about: 'nobody' })
		expect(errors).toEqual([{ line: 1, message: 'not valid JSON' }, { line: 2, message: 'ref "nobody" is not defined' }])
	})

	it('returns nothing to import when any line is wrong', () => {
		const result = parseImport(file(artist, record, song, question, { ...question, sources: [] }))
		expect(result.errors).toHaveLength(1)
		expect(result.entities).toEqual([])
		expect(result.questions).toEqual([])
	})

	it('stops listing errors after 50', () => {
		const lines = Array.from({ length: 80 }, () => '{oops')
		const errors = errorsOf(...lines)
		expect(errors).toHaveLength(51)
		expect(errors[50]).toEqual({ line: 0, message: 'more errors not shown' })
	})

	it('refuses a file over the size limit before reading it', () => {
		const errors = parseImport('x'.repeat(MAX_IMPORT_BYTES + 1)).errors
		expect(errors).toEqual([{ line: 0, message: 'the file is over 5 MB: split it' }])
	})

	it('refuses an empty file', () => {
		expect(parseImport('\n\n').errors).toEqual([{ line: 0, message: 'the file has no lines' }])
	})
})

describe('the example import file in docs/examples', () => {
	it('is valid, so it can be copied as a template', async () => {
		const { readFile } = await import('node:fs/promises')
		const text = await readFile(new URL('../../../../docs/examples/bank-import.jsonl', import.meta.url), 'utf8')
		const result = parseImport(text)
		expect(result.errors).toEqual([])
		expect(result.entities).toHaveLength(3)
		expect(result.questions).toHaveLength(3)
	})
})
