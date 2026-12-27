// Writes a validated import file: entities are matched to the ones already stored (by MusicBrainz
// id, then by alias) instead of duplicated, questions already stored for an entity are skipped,
// and every entity is queued at the lowest priority so the pipeline fills it within the daily cap.
// See docs/design/question-bank.md → "Import".
import type { ImportResult, ImportedEntity, ImportedQuestion } from './import.js'
import { aliasKey, mbidKey, normaliseText } from './keys.js'
import { CreatedBy, EntityKind, QuestionStatus, QueuePriority } from './model.js'
import type { BankStore, StoredEntity, StoredQuestion } from './port.js'
import { isAllowedSite, sitesOf } from './sites.js'

/** Imported questions don't say how surprising they are: the middle of the 1–5 scale */
const DEFAULT_INTEREST = 3

export interface ImportDeps {
	newId: (prefix: string) => string
	now: () => number
	/** Resolve and count everything, write nothing */
	dryRun: boolean
	/** The allowed sites as the admin has them now (they start as ALLOWED_SITES) */
	allowedSites: readonly string[]
}

export interface ImportReport {
	dryRun: boolean
	entitiesCreated: number
	entitiesReused: number
	questionsWritten: number
	/** Repeated in the file, or already stored for that entity */
	questionsSkipped: number
	/** Written, but with a source off the allowed list: flagged for the admin */
	questionsOffList: number
	entitiesQueued: number
}

// Artists first, so records and songs can be keyed on their artist's name; records before songs
const ORDER = [EntityKind.Artist, EntityKind.Record, EntityKind.Song]

export async function applyImport(file: ImportResult, store: BankStore, deps: ImportDeps): Promise<ImportReport> {
	if (file.errors.length) throw new Error('the import has errors: check it first')
	const report: ImportReport = { dryRun: deps.dryRun, entitiesCreated: 0, entitiesReused: 0, questionsWritten: 0, questionsSkipped: file.duplicates, questionsOffList: 0, entitiesQueued: 0 }
	const byRef = new Map<string, StoredEntity>()
	// Every key resolved so far in this file, in both modes, so a dry run (which writes nothing
	// for the table to find later) matches an entity listed twice exactly as a real run does
	const inFile = new Map<string, StoredEntity>()
	const names = new Map(file.entities.map((entity) => [entity.ref, entity.name]))

	for (const kind of ORDER) {
		for (const imported of file.entities.filter((entity) => entity.kind === kind)) {
			const keys = keysOf(imported, names)
			const seen = keys.map((key) => inFile.get(key)).find(Boolean)
			const stored = seen ? null : await store.findEntity(keys)
			const existing = seen ?? stored
			// An entity seen earlier in the file is the same object, so its other refs see the fill too
			const entity = existing ? fillEmpty(existing, imported, byRef) : newEntity(imported, byRef, deps.newId('ent'))
			if (existing) report.entitiesReused++
			else report.entitiesCreated++
			const allKeys = entity.mbid ? [...new Set([mbidKey(entity.mbid), ...keys])] : keys
			for (const key of allKeys) inFile.set(key, entity)
			byRef.set(imported.ref, entity)
			if (!deps.dryRun) await store.saveEntity(entity, allKeys)
		}
	}

	const known = new Map<string, Set<string>>()
	for (const imported of file.questions) {
		const about = byRef.get(imported.about)!
		// A dry run's new entity has an id the table has never seen, so this finds nothing for it
		if (!known.has(about.id)) known.set(about.id, await store.questionKeys(about.id))
		const keys = known.get(about.id)!
		const textKey = normaliseText(imported.text)
		if (keys.has(textKey)) {
			report.questionsSkipped++
			continue
		}
		keys.add(textKey)
		const question = toQuestion(imported, about, textKey, file.meta, deps)
		report.questionsWritten++
		if (question.offList) report.questionsOffList++
		if (deps.dryRun) continue
		await store.saveQuestion(question)
		for (const url of question.sources) await store.saveSource(url, [about.id])
	}

	const queued = [...new Set([...byRef.values()].map((entity) => entity.id))]
	report.entitiesQueued = queued.length
	if (!deps.dryRun && queued.length) await store.queue(queued, QueuePriority.Seed)
	return report
}

/** The pointer keys an imported entity can be found by: its MusicBrainz id first, then its alias */
function keysOf(imported: ImportedEntity, names: Map<string, string>): string[] {
	const alias = imported.kind === EntityKind.Artist
		? aliasKey(EntityKind.Artist, imported.name)
		: aliasKey(imported.kind, names.get(imported.artists[0]) ?? '', imported.name)
	return imported.mbid ? [mbidKey(imported.mbid), alias] : [alias]
}

const idsOf = (refs: string[], byRef: Map<string, StoredEntity>) => refs.map((ref) => byRef.get(ref)!.id)

function newEntity(imported: ImportedEntity, byRef: Map<string, StoredEntity>, id: string): StoredEntity {
	const { ref: _ref, artists, records, ...fields } = imported
	return { ...fields, id, artists: idsOf(artists, byRef), records: idsOf(records, byRef) }
}

/** The file only fills what the entity doesn't have yet; it never overwrites. Changes `entity` in place. */
function fillEmpty(entity: StoredEntity, imported: ImportedEntity, byRef: Map<string, StoredEntity>): StoredEntity {
	for (const field of ['mbid', 'lang', 'country', 'artistType', 'members', 'year', 'recordType', 'tracks'] as const) {
		if (entity[field] === undefined && imported[field] !== undefined) Object.assign(entity, { [field]: imported[field] })
	}
	if (!entity.artists.length) entity.artists = idsOf(imported.artists, byRef)
	if (!entity.records.length) entity.records = idsOf(imported.records, byRef)
	return entity
}

function toQuestion(imported: ImportedQuestion, about: StoredEntity, textKey: string, meta: ImportResult['meta'], deps: ImportDeps): StoredQuestion {
	const sites = sitesOf(imported.sources)
	const question: StoredQuestion = {
		id: deps.newId('q'), about: about.id, related: [...new Set([...about.records, ...about.artists])],
		kind: imported.kind, lang: imported.lang, text: imported.text, textKey, answer: imported.answer, options: imported.options,
		topic: imported.topic, difficulty: imported.difficulty, timeSensitive: imported.timeSensitive,
		sources: imported.sources, sites, offList: sites.some((site) => !isAllowedSite(site, deps.allowedSites)), interest: DEFAULT_INTEREST,
		status: QuestionStatus.Active, createdBy: CreatedBy.Import, createdAt: deps.now(),
		shown: 0, asked: 0, correct: 0, likes: 0, dislikes: 0, wrong: 0,
	}
	if (imported.refersTo) question.refersTo = imported.refersTo
	if (meta.model) question.model = meta.model
	if (meta.source) question.prompt = meta.source
	return question
}
