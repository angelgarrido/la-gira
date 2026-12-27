import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { DAILY_ENTITY_CAP, PER_GAME, pickForGame, withinCap } from '../budget.js'
import { Difficulty, EntityKind, QuestionKind, Topic } from '../model.js'
import { CheckProblem, parseCheck, parseExtract, parseWrite } from '../outputs.js'
import { MAX_QUERIES, buildQueries } from '../queries.js'
import { BankTask, TASKS } from '../tasks.js'

const DAY = 86_400_000

describe('buildQueries', () => {
	it('asks in Spanish about a Spanish artist', () => {
		expect(buildQueries({ kind: EntityKind.Artist, name: 'Rosalía', lang: 'es' })).toEqual(['"Rosalía" curiosidades', '"Rosalía" anécdotas', '"Rosalía" polémica', '"Rosalía" entrevista'])
	})

	it('mixes Spanish and the song\'s language when it is not Spanish', () => {
		expect(buildQueries({ kind: EntityKind.Song, name: 'Bohemian Rhapsody', artist: 'Queen', lang: 'en' })).toEqual([
			'"Bohemian Rhapsody" "Queen" historia de la canción', '"Bohemian Rhapsody" "Queen" song meaning interview',
			'"Bohemian Rhapsody" "Queen" curiosidades', '"Bohemian Rhapsody" "Queen" behind the song',
		])
	})

	it('treats an unknown language as not Spanish, so English sources are searched too', () => {
		const queries = buildQueries({ kind: EntityKind.Record, name: 'Motomami', artist: 'Rosalía' })
		expect(queries).toContain('"Motomami" "Rosalía" album recording story')
	})

	it.each([EntityKind.Artist, EntityKind.Record, EntityKind.Song])('never builds more than the query limit for a %s', (kind) => {
		for (const lang of ['es', 'en', undefined]) expect(buildQueries({ kind, name: 'X', artist: 'Y', lang }).length).toBeLessThanOrEqual(MAX_QUERIES)
	})

	it('drops quotes inside a name, so they cannot break the query', () => {
		expect(buildQueries({ kind: EntityKind.Artist, name: 'The "Best" Band', lang: 'es' })[0]).toBe('"The Best Band" curiosidades')
	})

	it.each(['Ke$ha', 'A$AP Rocky', '$$$', "Guns N' $&"])('keeps a %s in a name exactly as written', (name) => {
		expect(buildQueries({ kind: EntityKind.Song, name, artist: name, lang: 'es' })[0]).toBe(`"${name}" "${name}" historia de la canción`)
	})

	it('leaves the artist out when a song or record has none', () => {
		expect(buildQueries({ kind: EntityKind.Song, name: 'Despechá', lang: 'es' })[0]).toBe('"Despechá" historia de la canción')
	})
})

describe('budget', () => {
	it('keeps the agreed limits', () => {
		expect(DAILY_ENTITY_CAP).toBe(100)
		expect(PER_GAME).toEqual({ [EntityKind.Song]: 5, [EntityKind.Record]: 2, [EntityKind.Artist]: 2 })
	})

	it('queues from a game at most 5 songs, 2 records and 2 artists, the ones with fewest questions first', () => {
		const songs = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, kind: EntityKind.Song, active: 7 - i }))
		const records = [0, 1, 2].map((i) => ({ id: `r${i}`, kind: EntityKind.Record, active: 9 - i }))
		const artists = [0, 1, 2].map((i) => ({ id: `a${i}`, kind: EntityKind.Artist, active: i }))
		expect(pickForGame([...songs, ...records, ...artists], 0)).toEqual(['s7', 's6', 's5', 's4', 's3', 'r2', 'r1', 'a0', 'a1'])
	})

	it('skips what already has enough questions, is waiting after an empty run, or is already being processed', () => {
		const picked = pickForGame([
			{ id: 'full', kind: EntityKind.Song, active: 5 },
			{ id: 'waiting', kind: EntityKind.Song, active: 0, exhaustedUntil: 2 * DAY },
			{ id: 'running', kind: EntityKind.Song, active: 0, running: true },
			{ id: 'waited', kind: EntityKind.Song, active: 0, exhaustedUntil: DAY },
			{ id: 'new', kind: EntityKind.Song, active: 0 },
		], DAY)
		expect(picked).toEqual(['waited', 'new'])
	})

	it('lists an entity once even if the game has it twice', () => {
		expect(pickForGame([{ id: 's', kind: EntityKind.Song, active: 0 }, { id: 's', kind: EntityKind.Song, active: 0 }], 0)).toEqual(['s'])
	})

	it.each([[0, 30, 30], [90, 30, 10], [100, 5, 0], [120, 5, 0]])('with %i used today, %i wanted → %i allowed', (used, wanted, allowed) => {
		expect(withinCap(used, wanted)).toBe(allowed)
	})
})

describe('task registry', () => {
	it.each(Object.values(BankTask))('%s starts on Opus 5.5 with a prompt file that exists', async (task) => {
		const profile = TASKS[task]
		expect(profile.model).toBe('claude-opus-5-5')
		const prompt = await readFile(new URL(`../../../prompts/${profile.prompt}`, import.meta.url), 'utf8')
		expect(prompt.length).toBeGreaterThan(200)
	})

	it.each([BankTask.Check, BankTask.Passage])('%s says its positions are numbered from 0, as the code reads them', async (task) => {
		const prompt = await readFile(new URL(`../../../prompts/${TASKS[task].prompt}`, import.meta.url), 'utf8')
		expect(prompt).toMatch(/numbered from 0/)
	})

	it.each([
		[BankTask.Extract, Object.values(Topic)],
		[BankTask.Write, [...Object.values(QuestionKind), ...Object.values(Difficulty)]],
		[BankTask.Check, Object.values(CheckProblem).filter((problem) => problem !== CheckProblem.NoVerdict)],
	])('the %s prompt names every value its schema allows', async (task, values) => {
		const prompt = await readFile(new URL(`../../../prompts/${TASKS[task].prompt}`, import.meta.url), 'utf8')
		for (const value of values) expect(prompt).toContain(`\`${value}\``)
	})

	it.each(Object.values(BankTask))('%s has a schema structured outputs accepts: every object closed, no numeric or length limits', (task) => {
		const objects: Record<string, unknown>[] = []
		const walk = (node: unknown) => {
			if (!node || typeof node !== 'object') return
			const record = node as Record<string, unknown>
			if (record.type === 'object') objects.push(record)
			for (const key of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) expect(record).not.toHaveProperty(key)
			for (const value of Object.values(record)) walk(value)
		}
		walk(TASKS[task].schema)
		expect(objects.length).toBeGreaterThan(0)
		for (const object of objects) {
			expect(object.additionalProperties).toBe(false)
			expect(Object.keys(object.properties as object).sort()).toEqual([...(object.required as string[])].sort())
		}
	})
})

describe('parseExtract', () => {
	const context = { entities: ['ent_song', 'ent_artist'], facts: ['fact_1'] }
	const fact = { about: 'ent_song', statement: 'Se grabó en una semana.', topic: 'story', interest: 4, refersTo: '2022', timeSensitive: false, repeatsFact: null, citesSite: null }

	it('keeps good facts and turns unknown ids into new facts', () => {
		const result = parseExtract({ facts: [fact, { ...fact, statement: 'Otra cosa.', repeatsFact: 'fact_1' }, { ...fact, statement: 'Y otra.', repeatsFact: 'fact_9' }] }, context)
		expect(result.facts).toEqual([
			{ about: 'ent_song', statement: 'Se grabó en una semana.', topic: Topic.Story, interest: 4, refersTo: '2022', timeSensitive: false },
			{ about: 'ent_song', statement: 'Otra cosa.', topic: Topic.Story, interest: 4, refersTo: '2022', timeSensitive: false, repeatsFact: 'fact_1' },
			{ about: 'ent_song', statement: 'Y otra.', topic: Topic.Story, interest: 4, refersTo: '2022', timeSensitive: false },
		])
		expect(result.dropped).toEqual([])
	})

	it.each([
		['about an entity it was not given', { about: 'ent_other' }, 'unknown entity'],
		['an empty statement', { statement: ' ' }, 'empty statement'],
		['a statement over 300 characters', { statement: 'x'.repeat(301) }, 'statement too long'],
		['interest out of range', { interest: 6 }, 'interest must be 1 to 5'],
		['interest not whole', { interest: 2.5 }, 'interest must be 1 to 5'],
		['an unknown topic', { topic: 'drama' }, 'unknown topic'],
	])('drops a fact %s, and says why', (_name, change, reason) => {
		const result = parseExtract({ facts: [{ ...fact, ...change }] }, context)
		expect(result.facts).toEqual([])
		expect(result.dropped).toEqual([{ index: 0, reason }])
	})

	it.each([
		['www.Hola.com', 'hola.com'],
		['https://www.billboard.com/music/x', 'billboard.com'],
		['Billboard', undefined], // a name, not a site: it would never match the site of a page
		['¡Hola!', undefined],
		['hola .com', undefined],
	])('keeps the site a page says the story came from: %s → %s', (cited, site) => {
		expect(parseExtract({ facts: [{ ...fact, citesSite: cited }] }, context).facts[0].citesSite).toBe(site)
	})

	it.each([null, 'facts', { facts: 'none' }, []])('refuses output that is not the expected shape: %o', (output) => {
		expect(() => parseExtract(output, context)).toThrow('extract output')
	})
})

describe('parseWrite', () => {
	const context = { facts: ['fact_1', 'fact_2'] }
	const question = { fact: 'fact_1', kind: 'choice', text: '¿Dónde se grabó?', answer: 'Mallorca', options: ['Ibiza', 'Cádiz', 'Lanzarote'], difficulty: 'medium' }

	it('keeps good questions', () => {
		expect(parseWrite({ questions: [question] }, context)).toEqual({
			questions: [{ fact: 'fact_1', kind: QuestionKind.Choice, text: '¿Dónde se grabó?', answer: 'Mallorca', options: ['Ibiza', 'Cádiz', 'Lanzarote'], difficulty: Difficulty.Medium }],
			dropped: [],
		})
	})

	it.each([
		['about a fact it was not given', { fact: 'fact_9' }, 'unknown fact'],
		['of an unknown kind', { kind: 'quiz' }, 'unknown kind'],
		['of an unknown difficulty', { difficulty: 'trivial' }, 'unknown difficulty'],
		['with an empty text', { text: '' }, 'empty text'],
		['with an empty answer', { answer: '' }, 'empty answer'],
		['with two options', { options: ['a', 'b'] }, 'a choice question needs exactly 3 wrong options'],
		['with an option equal to the answer', { options: ['Mallorca', 'b', 'c'] }, 'an option repeats the answer'],
		['with a number answer that is not a number', { kind: 'number', answer: 'muchos', options: [] }, 'a number question needs a number as its answer'],
	])('drops a question %s, and says why', (_name, change, reason) => {
		const result = parseWrite({ questions: [{ ...question, ...change }] }, context)
		expect(result.questions).toEqual([])
		expect(result.dropped).toEqual([{ index: 0, reason: expect.stringContaining(reason) }])
	})

	it('drops a second question in the same kind from the same fact', () => {
		const result = parseWrite({ questions: [question, { ...question, text: 'Otra pregunta' }, { ...question, kind: 'open', options: [] }] }, context)
		expect(result.questions.map((q) => q.kind)).toEqual([QuestionKind.Choice, QuestionKind.Open])
		expect(result.dropped).toEqual([{ index: 1, reason: 'a second choice question from the same fact' }])
	})

	it.each([null, { questions: {} }])('refuses output that is not the expected shape: %o', (output) => {
		expect(() => parseWrite(output, context)).toThrow('write output')
	})
})

describe('parseCheck', () => {
	it('passes only the questions the check approves', () => {
		const verdicts = parseCheck({ verdicts: [{ question: 0, ok: true, problem: null }, { question: 1, ok: false, problem: 'gives-away' }] }, 3)
		expect(verdicts).toEqual([{ ok: true }, { ok: false, problem: CheckProblem.GivesAway }, { ok: false, problem: CheckProblem.NoVerdict }])
	})

	it('fails closed: a verdict that is not clearly ok is a failure', () => {
		const verdicts = parseCheck({ verdicts: [{ question: 0, ok: 'yes', problem: null }, { question: 1, ok: true, problem: 'wrong-entity' }, { question: 7, ok: true, problem: null }] }, 2)
		expect(verdicts).toEqual([{ ok: false, problem: CheckProblem.NoVerdict }, { ok: false, problem: CheckProblem.WrongEntity }])
	})

	it('never lets a later ok undo a failure for the same question', () => {
		expect(parseCheck({ verdicts: [{ question: 0, ok: false, problem: 'not-supported' }, { question: 0, ok: true, problem: null }] }, 1)).toEqual([{ ok: false, problem: CheckProblem.NotSupported }])
		expect(parseCheck({ verdicts: [{ question: 0, ok: true, problem: null }, { question: 0, ok: false, problem: 'gives-away' }] }, 1)).toEqual([{ ok: false, problem: CheckProblem.GivesAway }])
	})

	it('treats an unknown problem as "other"', () => {
		expect(parseCheck({ verdicts: [{ question: 0, ok: false, problem: 'meh' }] }, 1)).toEqual([{ ok: false, problem: CheckProblem.Other }])
	})

	it('refuses output that is not the expected shape', () => {
		expect(() => parseCheck({ verdict: [] }, 1)).toThrow('check output')
	})
})
