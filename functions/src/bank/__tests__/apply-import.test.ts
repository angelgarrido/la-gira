import { describe, expect, it } from 'vitest'
import { applyImport } from '../apply-import.js'
import { parseImport } from '../import.js'
import { aliasKey } from '../keys.js'
import { CreatedBy, Difficulty, EntityKind, QuestionKind, QuestionStatus, QueuePriority, Topic } from '../model.js'
import type { BankStore, StoredEntity, StoredQuestion } from '../port.js'
import { ALLOWED_SITES } from '../sites.js'

/** The table, in memory: what the DynamoDB adapter will do, minus DynamoDB */
class FakeStore implements BankStore {
	entities = new Map<string, StoredEntity>()
	/** Pointer items: an alias or an mbid key → entity id */
	aliases = new Map<string, string>()
	questions: StoredQuestion[] = []
	sources = new Map<string, string[]>()
	queued: { ids: string[]; priority: QueuePriority }[] = []

	async findEntity(keys: string[]) {
		const id = keys.map((key) => this.aliases.get(key)).find(Boolean)
		return id ? structuredClone(this.entities.get(id)!) : null
	}
	async saveEntity(entity: StoredEntity, keys: string[]) {
		// One transaction in DynamoDB: nothing is written if a key already points elsewhere
		const taken = keys.find((key) => this.aliases.has(key) && this.aliases.get(key) !== entity.id)
		if (taken) throw new Error(`${taken} already points to another entity`)
		this.entities.set(entity.id, structuredClone(entity))
		for (const key of keys) this.aliases.set(key, entity.id)
	}
	async questionKeys(entityId: string) {
		return new Set(this.questions.filter((question) => question.about === entityId).map((question) => question.textKey))
	}
	async saveQuestion(question: StoredQuestion) {
		this.questions.push(structuredClone(question))
	}
	async saveSource(url: string, entityIds: string[]) {
		this.sources.set(url, [...new Set([...(this.sources.get(url) ?? []), ...entityIds])])
	}
	async queue(ids: string[], priority: QueuePriority) {
		this.queued.push({ ids: [...ids], priority })
	}
}

const line = (value: object) => JSON.stringify({ v: 1, ...value })
const ARTIST = line({ type: 'artist', ref: 'rosalia', name: 'Rosalía', country: 'ES', lang: 'es' })
const RECORD = line({ type: 'record', ref: 'motomami', name: 'Motomami', artists: ['rosalia'], year: 2022 })
const TITLE_TRACK = line({ type: 'song', ref: 'motomami-song', name: 'Motomami', artists: ['rosalia'], records: ['motomami'] })
const SONG = line({ type: 'song', ref: 'despecha', name: 'Despechá', artists: ['rosalia'], records: ['motomami'], year: 2022, lang: 'es' })
const QUESTION = line({ type: 'question', about: 'despecha', kind: 'open', lang: 'es', text: '¿Dónde se grabó el vídeo?', answer: 'Mallorca', topic: 'story', sources: ['https://hola.com/a'] })
const META = line({ type: 'meta', source: 'batch 1', model: 'some-model' })

let ids = 0
const deps = (dryRun = false, allowedSites = ALLOWED_SITES) => ({ newId: (prefix: string) => `${prefix}_${++ids}`, now: () => 1_000, dryRun, allowedSites })
const parsed = (...lines: string[]) => {
	const result = parseImport(lines.join('\n'))
	expect(result.errors).toEqual([])
	return result
}

describe('applyImport', () => {
	it('creates the entities with their links and writes the questions, linked to their entity and the ones above it', async () => {
		ids = 0
		const store = new FakeStore()
		const report = await applyImport(parsed(META, ARTIST, RECORD, SONG, QUESTION), store, deps())

		expect(report).toEqual({ dryRun: false, entitiesCreated: 3, entitiesReused: 0, questionsWritten: 1, questionsSkipped: 0, questionsOffList: 0, entitiesQueued: 3 })
		const [artist, record, song] = [...store.entities.values()]
		expect(artist).toMatchObject({ kind: EntityKind.Artist, name: 'Rosalía', country: 'ES', artists: [], records: [] })
		expect(record).toMatchObject({ kind: EntityKind.Record, name: 'Motomami', year: 2022, artists: [artist.id] })
		expect(song).toMatchObject({ kind: EntityKind.Song, name: 'Despechá', artists: [artist.id], records: [record.id] })
		expect(store.aliases.get(aliasKey(EntityKind.Song, 'Rosalía', 'Despechá'))).toBe(song.id)
		expect(store.entities.get(song.id)).not.toHaveProperty('ref')

		expect(store.questions).toEqual([{
			id: expect.stringMatching(/^q_/), about: song.id, related: [record.id, artist.id], kind: QuestionKind.Open, lang: 'es',
			text: '¿Dónde se grabó el vídeo?', textKey: 'donde se grabo el video', answer: 'Mallorca', options: [], topic: Topic.Story,
			difficulty: Difficulty.Medium, timeSensitive: false, sources: ['https://hola.com/a'], sites: ['hola.com'], offList: false,
			interest: 3, status: QuestionStatus.Active, createdBy: CreatedBy.Import, model: 'some-model', prompt: 'batch 1', createdAt: 1_000,
			shown: 0, asked: 0, correct: 0, likes: 0, dislikes: 0, wrong: 0,
		}])
		expect(store.sources.get('https://hola.com/a')).toEqual([song.id])
		expect(store.queued).toEqual([{ ids: [artist.id, record.id, song.id], priority: QueuePriority.Seed }])
	})

	it('keeps a title track apart from its album', async () => {
		const store = new FakeStore()
		await applyImport(parsed(ARTIST, RECORD, TITLE_TRACK), store, deps())
		expect([...store.entities.values()].map((entity) => entity.kind)).toEqual([EntityKind.Artist, EntityKind.Record, EntityKind.Song])
	})

	it('reuses entities already in the table, by alias or by MusicBrainz id, and only fills their empty fields', async () => {
		const store = new FakeStore()
		await applyImport(parsed(line({ type: 'artist', ref: 'r', name: 'Rosalía', country: 'ES' })), store, deps())
		const [existing] = store.entities.values()
		store.entities.set(existing.id, { ...existing, mbid: '11111111-1111-4111-8111-111111111111' })

		const report = await applyImport(parsed(
			line({ type: 'artist', ref: 'a', name: 'ROSALÍA', country: 'PR', lang: 'es' }),
			line({ type: 'artist', ref: 'b', name: 'La Rosalía', mbid: '11111111-1111-4111-8111-111111111111' }),
		), store, deps())

		expect(report).toMatchObject({ entitiesCreated: 0, entitiesReused: 2 })
		expect(store.entities.size).toBe(1)
		expect(store.entities.get(existing.id)).toMatchObject({ name: 'Rosalía', country: 'ES', lang: 'es' })
	})

	it('skips questions the table already has for that entity, however they are spelled', async () => {
		const store = new FakeStore()
		await applyImport(parsed(ARTIST, RECORD, SONG, QUESTION), store, deps())
		const again = line({ type: 'question', about: 'despecha', kind: 'open', lang: 'es', text: '¿DONDE se grabó el video?', answer: 'Mallorca', sources: ['https://hola.com/b'] })
		const report = await applyImport(parsed(ARTIST, RECORD, SONG, again), store, deps())
		expect(report).toMatchObject({ questionsWritten: 0, questionsSkipped: 1, entitiesReused: 3 })
		expect(store.questions).toHaveLength(1)
	})

	it('counts the file\'s own repeated questions as skipped too', async () => {
		const report = await applyImport(parsed(ARTIST, RECORD, SONG, QUESTION, QUESTION.replace('vídeo', 'VIDEO')), new FakeStore(), deps())
		expect(report).toMatchObject({ questionsWritten: 1, questionsSkipped: 1 })
	})

	it('imports questions from sites off the allowed list, flagged', async () => {
		const store = new FakeStore()
		const offList = line({ type: 'question', about: 'despecha', kind: 'open', lang: 'es', text: '¿Quién dirigió el vídeo?', answer: 'Alguien', sources: ['https://example.com/x', 'https://www.hola.com/y'] })
		const report = await applyImport(parsed(ARTIST, RECORD, SONG, offList), store, deps())
		expect(report).toMatchObject({ questionsWritten: 1, questionsOffList: 1 })
		expect(store.questions[0]).toMatchObject({ offList: true, sites: ['example.com', 'hola.com'] })
	})

	it('writes nothing on a dry run, and reports what it would do', async () => {
		const store = new FakeStore()
		const report = await applyImport(parsed(ARTIST, RECORD, SONG, QUESTION), store, deps(true))
		expect(report).toEqual({ dryRun: true, entitiesCreated: 3, entitiesReused: 0, questionsWritten: 1, questionsSkipped: 0, questionsOffList: 0, entitiesQueued: 3 })
		expect(store.entities.size).toBe(0)
		expect(store.questions).toEqual([])
		expect(store.sources.size).toBe(0)
		expect(store.queued).toEqual([])
	})

	it('matches a song the file lists twice under two refs, even on a dry run that writes nothing', async () => {
		const twice = line({ type: 'song', ref: 'despecha-2', name: 'DESPECHÁ - Single', artists: ['rosalia'] })
		const report = await applyImport(parsed(ARTIST, RECORD, SONG, twice), new FakeStore(), deps(true))
		expect(report).toMatchObject({ entitiesCreated: 3, entitiesReused: 1, entitiesQueued: 3 })
	})

	const MBID = '22222222-2222-4222-8222-222222222222'
	it.each([
		['the same song twice by alias', [ARTIST, RECORD, SONG, line({ type: 'song', ref: 'd2', name: 'DESPECHÁ - Single', artists: ['rosalia'] })]],
		['the same artist twice by MusicBrainz id, under two names', [
			line({ type: 'artist', ref: 'a1', name: 'Rosalía', mbid: MBID }), line({ type: 'artist', ref: 'a2', name: 'La Rosalía', mbid: MBID }),
			line({ type: 'song', ref: 's', name: 'Despechá', artists: ['a2'] }),
		]],
		['a title track and its album', [ARTIST, RECORD, TITLE_TRACK]],
		['a question repeated in the file', [ARTIST, RECORD, SONG, QUESTION, QUESTION.replace('vídeo', 'VIDEO')]],
	])('reports the same on a dry run as on a real run: %s', async (_name, lines) => {
		const dry = await applyImport(parsed(...lines), new FakeStore(), deps(true))
		const real = await applyImport(parsed(...lines), new FakeStore(), deps())
		expect({ ...dry, dryRun: false }).toEqual(real)
	})

	it('finds a stored entity by its MusicBrainz id and links the file\'s songs to it', async () => {
		const store = new FakeStore()
		await applyImport(parsed(line({ type: 'artist', ref: 'a', name: 'Rosalía', mbid: MBID })), store, deps())
		await applyImport(parsed(line({ type: 'artist', ref: 'b', name: 'La Rosalía', mbid: MBID }), line({ type: 'song', ref: 's', name: 'Despechá', artists: ['b'] })), store, deps())
		const [artist, song] = [...store.entities.values()]
		expect(store.entities.size).toBe(2)
		expect(song.artists).toEqual([artist.id])
		expect(store.aliases.get(aliasKey(EntityKind.Artist, 'La Rosalía'))).toBe(artist.id)
	})

	it('fills a stored entity\'s links only when it has none', async () => {
		const store = new FakeStore()
		await applyImport(parsed(ARTIST, line({ type: 'song', ref: 'despecha', name: 'Despechá', artists: ['rosalia'] })), store, deps())
		await applyImport(parsed(ARTIST, RECORD, SONG), store, deps())
		const song = [...store.entities.values()].find((entity) => entity.kind === EntityKind.Song)!
		const record = [...store.entities.values()].find((entity) => entity.kind === EntityKind.Record)!
		expect(song.records).toEqual([record.id])
	})

	it('queues each entity once, new and reused alike', async () => {
		const store = new FakeStore()
		await applyImport(parsed(ARTIST), store, deps())
		await applyImport(parsed(ARTIST, RECORD, SONG), store, deps())
		expect(store.queued[1].ids).toHaveLength(3)
	})

	it('fails rather than create a duplicate when another writer took the alias meanwhile', async () => {
		const store = new FakeStore()
		await applyImport(parsed(ARTIST), store, deps())
		const stale = Object.assign(Object.create(store) as FakeStore, { findEntity: async () => null })
		await expect(applyImport(parsed(ARTIST), stale, deps())).rejects.toThrow('already points to another entity')
	})

	it('flags sites by host, so another Wikipedia is off the list', async () => {
		const store = new FakeStore()
		const fr = line({ type: 'question', about: 'despecha', kind: 'open', lang: 'es', text: '¿Quién?', answer: 'Alguien', sources: ['https://fr.wikipedia.org/wiki/X'] })
		await applyImport(parsed(ARTIST, RECORD, SONG, fr), store, deps())
		expect(store.questions[0].offList).toBe(true)
	})

	it('uses the allowed list it is given, so a site the admin added is not flagged', async () => {
		const store = new FakeStore()
		const offList = line({ type: 'question', about: 'despecha', kind: 'open', lang: 'es', text: '¿Quién?', answer: 'Alguien', sources: ['https://example.com/x'] })
		await applyImport(parsed(ARTIST, RECORD, SONG, offList), store, deps(false, [...ALLOWED_SITES, 'example.com']))
		expect(store.questions[0].offList).toBe(false)
	})

	it('refuses a file that did not validate', async () => {
		await expect(applyImport(parseImport('{oops'), new FakeStore(), deps())).rejects.toThrow('the import has errors')
	})
})
