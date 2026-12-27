import { describe, expect, it } from 'vitest'
import { applyImport } from '../apply-import.js'
import { parseImport } from '../import.js'
import { aliasKey } from '../keys.js'
import { CreatedBy, Difficulty, EntityKind, QuestionKind, QuestionStatus, QueuePriority, Topic } from '../model.js'
import type { BankStore, StoredEntity, StoredQuestion } from '../port.js'

/** The table, in memory: what the DynamoDB adapter will do, minus DynamoDB */
class FakeStore implements BankStore {
	entities = new Map<string, StoredEntity>()
	aliases = new Map<string, string>()
	questions: StoredQuestion[] = []
	sources = new Map<string, string[]>()
	queued: { ids: string[]; priority: QueuePriority }[] = []

	async findEntity(mbid: string | undefined, alias: string) {
		const byMbid = mbid ? [...this.entities.values()].find((entity) => entity.mbid === mbid) : undefined
		const id = byMbid?.id ?? this.aliases.get(alias)
		return id ? structuredClone(this.entities.get(id)!) : null
	}
	async saveEntity(entity: StoredEntity, aliases: string[]) {
		this.entities.set(entity.id, structuredClone(entity))
		for (const alias of aliases) if (!this.aliases.has(alias)) this.aliases.set(alias, entity.id)
	}
	async questionKeys(entityId: string) {
		return new Set(this.questions.filter((question) => question.about === entityId).map((question) => question.textKey))
	}
	async saveQuestion(question: StoredQuestion) {
		this.questions.push(structuredClone(question))
	}
	async saveSource(url: string, entityIds: string[]) {
		if (!this.sources.has(url)) this.sources.set(url, entityIds)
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
const deps = (dryRun = false) => ({ newId: (prefix: string) => `${prefix}_${++ids}`, now: () => 1_000, dryRun })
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

	it('refuses a file that did not validate', async () => {
		await expect(applyImport(parseImport('{oops'), new FakeStore(), deps())).rejects.toThrow('the import has errors')
	})
})
