// Reads and checks an import file (JSON Lines) before anything is written: a starting bank or a
// seed list made outside the pipeline. See docs/design/question-bank.md → "Import".
// Nothing here touches the table; resolving entities against it and writing is the store's job.
import { normaliseText } from './keys.js'
import { ArtistType, Difficulty, EntityKind, QuestionKind, RecordType, Topic } from './model.js'

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_ERRORS = 50
const MAX_TEXT = 200
const MAX_ANSWER = 80
const MAX_OPTION = 80
const MIN_YEAR = 1900
const MAX_YEAR = 2100
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const TWO_LETTERS = /^[a-z]{2}$/
const COUNTRY = /^[A-Z]{2}$/
// Whole numbers, or a dot for decimals; no thousands separators, so "1,000" can't be read two ways
const NUMBER = /^-?\d+(\.\d+)?$/

export interface ImportedEntity {
	ref: string
	kind: EntityKind
	name: string
	mbid?: string
	lang?: string
	country?: string
	artistType?: ArtistType
	members?: string[]
	year?: number
	recordType?: RecordType
	tracks?: number
	/** Refs of the artists of a record or a song */
	artists: string[]
	/** Refs of the records a song is on */
	records: string[]
}

export interface ImportedQuestion {
	about: string
	kind: QuestionKind
	lang: string
	text: string
	answer: string
	options: string[]
	topic: Topic
	difficulty: Difficulty
	refersTo?: string
	timeSensitive: boolean
	sources: string[]
}

export interface ImportError {
	/** 1-based; 0 for the file as a whole */
	line: number
	message: string
}

export interface ImportResult {
	errors: ImportError[]
	meta: { source?: string; model?: string }
	entities: ImportedEntity[]
	questions: ImportedQuestion[]
	/** Questions dropped because the file already had the same one for the same entity */
	duplicates: number
}

type Line = Record<string, unknown>

// Unknown fields are refused, so a typo ("optons") doesn't silently lose data
const COMMON = ['v', 'type']
const FIELDS: Record<string, Set<string>> = {
	meta: new Set([...COMMON, 'source', 'model']),
	[EntityKind.Artist]: new Set([...COMMON, 'ref', 'name', 'mbid', 'lang', 'country', 'artistType', 'members']),
	[EntityKind.Record]: new Set([...COMMON, 'ref', 'name', 'mbid', 'lang', 'artists', 'year', 'recordType', 'tracks']),
	[EntityKind.Song]: new Set([...COMMON, 'ref', 'name', 'mbid', 'lang', 'artists', 'records', 'year']),
	question: new Set([...COMMON, 'about', 'kind', 'lang', 'text', 'answer', 'options', 'topic', 'difficulty', 'refersTo', 'timeSensitive', 'sources']),
}

class Problems {
	readonly list: ImportError[] = []
	add(line: number, message: string) {
		if (this.list.length < MAX_ERRORS) this.list.push({ line, message })
		else if (this.list.length === MAX_ERRORS) this.list.push({ line: 0, message: 'more errors not shown' })
	}
}

const empty = (errors: ImportError[]): ImportResult => ({ errors, meta: {}, entities: [], questions: [], duplicates: 0 })

export function parseImport(text: string): ImportResult {
	if (Buffer.byteLength(text, 'utf8') > MAX_IMPORT_BYTES) return empty([{ line: 0, message: 'the file is over 5 MB: split it' }])
	const problems = new Problems()
	const entities: { entity: ImportedEntity; line: number }[] = []
	const questions: { question: ImportedQuestion; line: number }[] = []
	const meta: ImportResult['meta'] = {}
	// Refs of entity lines that were refused: lines pointing to them get no second error
	const broken = new Set<string>()
	let lines = 0

	// Excel and some Windows editors start UTF-8 files with a byte order mark
	text.replace(/^\uFEFF/, '').split('\n').forEach((raw, index) => {
		if (!raw.trim()) return
		lines++
		const at = index + 1
		const problem = (message: string) => problems.add(at, message)
		let value: unknown
		try {
			value = JSON.parse(raw)
		} catch {
			return problem('not valid JSON')
		}
		if (!value || typeof value !== 'object' || Array.isArray(value)) return problem('not an object')
		const line = value as Line
		if (line.v !== 1) return problem('"v" must be 1')
		const fields = FIELDS[line.type as string]
		if (!fields) return problem(`unknown type ${JSON.stringify(line.type)}`)
		const unknown = Object.keys(line).filter((field) => !fields.has(field))
		if (unknown.length) {
			if (typeof line.ref === 'string') broken.add(line.ref.trim())
			return problem(unknown.map((field) => `unknown field ${JSON.stringify(field)}`).join(', '))
		}
		if (line.type === 'meta') {
			meta.source = optionalString(line.source)
			meta.model = optionalString(line.model)
		} else if (line.type === 'question') {
			const question = readQuestion(line, problem)
			if (question) questions.push({ question, line: at })
		} else {
			const entity = readEntity(line, line.type as EntityKind, problem)
			if (entity) entities.push({ entity, line: at })
			else if (typeof line.ref === 'string') broken.add(line.ref.trim())
		}
	})
	if (!lines) return empty([{ line: 0, message: 'the file has no lines' }])

	checkRefs(entities, questions, broken, problems)
	if (problems.list.length) return empty(problems.list)

	const seen = new Set<string>()
	const unique = questions.map(({ question }) => question).filter((question) => {
		const key = `${question.about}|${normaliseText(question.text)}`
		if (seen.has(key)) return false
		seen.add(key)
		return true
	})
	return { errors: [], meta, entities: entities.map(({ entity }) => entity), questions: unique, duplicates: questions.length - unique.length }
}

function checkRefs(entities: { entity: ImportedEntity; line: number }[], questions: { question: ImportedQuestion; line: number }[], broken: Set<string>, problems: Problems) {
	const defined = new Map<string, { kind: EntityKind; line: number }>()
	for (const { entity, line } of entities) {
		const earlier = defined.get(entity.ref)
		if (earlier) problems.add(line, `ref "${entity.ref}" is already defined on line ${earlier.line}`)
		else defined.set(entity.ref, { kind: entity.kind, line })
	}
	const expect = (line: number, ref: string, kind?: EntityKind) => {
		if (broken.has(ref)) return // already reported on its own line
		const target = defined.get(ref)
		if (!target) problems.add(line, `ref "${ref}" is not defined`)
		else if (kind && target.kind !== kind) problems.add(line, `ref "${ref}" is not ${kind === EntityKind.Artist ? 'an' : 'a'} ${kind}`)
	}
	for (const { entity, line } of entities) {
		for (const ref of entity.artists) expect(line, ref, EntityKind.Artist)
		for (const ref of entity.records) expect(line, ref, EntityKind.Record)
	}
	for (const { question, line } of questions) expect(line, question.about)
}

function readEntity(line: Line, kind: EntityKind, problem: (message: string) => void): ImportedEntity | null {
	let ok = true
	const fail = (message: string) => { ok = false; problem(message) }
	const ref = requiredString(line, 'ref', fail)
	const name = requiredString(line, 'name', fail)
	const entity: ImportedEntity = { ref, kind, name, artists: [], records: [] }

	if (line.mbid !== undefined) {
		const mbid = typeof line.mbid === 'string' ? line.mbid.toLowerCase() : ''
		if (MBID.test(mbid)) entity.mbid = mbid
		else fail('"mbid" must be a MusicBrainz id')
	}
	if (line.lang !== undefined) {
		if (typeof line.lang === 'string' && TWO_LETTERS.test(line.lang)) entity.lang = line.lang
		else fail('"lang" must be a two-letter code')
	}
	if (kind === EntityKind.Artist) {
		if (line.country !== undefined) {
			if (typeof line.country === 'string' && COUNTRY.test(line.country)) entity.country = line.country
			else fail('"country" must be a two-letter code')
		}
		if (line.artistType !== undefined) entity.artistType = enumValue(ArtistType, line, 'artistType', fail)
		if (line.members !== undefined) {
			if (isStringList(line.members)) entity.members = line.members
			else fail('"members" must be a list of names')
		}
	} else {
		entity.artists = refList(line, 'artists', true, fail)
		if (line.year !== undefined) {
			if (Number.isInteger(line.year) && (line.year as number) >= MIN_YEAR && (line.year as number) <= MAX_YEAR) entity.year = line.year as number
			else fail(`"year" must be a year between ${MIN_YEAR} and ${MAX_YEAR}`)
		}
	}
	if (kind === EntityKind.Record) {
		if (line.recordType !== undefined) entity.recordType = enumValue(RecordType, line, 'recordType', fail)
		if (line.tracks !== undefined) {
			if (Number.isInteger(line.tracks) && (line.tracks as number) > 0) entity.tracks = line.tracks as number
			else fail('"tracks" must be a positive whole number')
		}
	}
	if (kind === EntityKind.Song) entity.records = refList(line, 'records', false, fail)
	return ok ? entity : null
}

function readQuestion(line: Line, problem: (message: string) => void): ImportedQuestion | null {
	let ok = true
	const fail = (message: string) => { ok = false; problem(message) }
	const about = requiredString(line, 'about', fail)
	const kind = enumValue(QuestionKind, line, 'kind', fail)
	const lang = requiredString(line, 'lang', fail)
	if (lang && !TWO_LETTERS.test(lang)) fail('"lang" must be a two-letter code')
	const text = requiredString(line, 'text', fail)
	if (text.length > MAX_TEXT) fail(`"text" is longer than ${MAX_TEXT} characters`)
	const answer = requiredString(line, 'answer', fail)
	if (answer.length > MAX_ANSWER) fail(`"answer" is longer than ${MAX_ANSWER} characters`)

	const options = line.options === undefined ? [] : isStringList(line.options) ? line.options.map((option) => option.trim()) : null
	if (!options) fail('"options" must be a list of texts')
	else checkOptions(kind, answer, options, fail)

	const question: ImportedQuestion = {
		about, kind: kind as QuestionKind, lang, text, answer, options: options ?? [],
		topic: line.topic === undefined ? Topic.Trivia : enumValue(Topic, line, 'topic', fail) as Topic,
		difficulty: line.difficulty === undefined ? Difficulty.Medium : enumValue(Difficulty, line, 'difficulty', fail) as Difficulty,
		timeSensitive: false,
		sources: [],
	}
	if (line.refersTo !== undefined) {
		if (typeof line.refersTo === 'string' && line.refersTo.trim()) question.refersTo = line.refersTo.trim()
		else fail('"refersTo" must be a date or a year')
	}
	if (line.timeSensitive !== undefined) {
		if (typeof line.timeSensitive === 'boolean') question.timeSensitive = line.timeSensitive
		else fail('"timeSensitive" must be true or false')
	}
	question.sources = readSources(line.sources, fail)
	return ok ? question : null
}

function checkOptions(kind: QuestionKind | undefined, answer: string, options: string[], fail: (message: string) => void) {
	if (options.some((option) => option.length > MAX_OPTION)) fail(`an option is longer than ${MAX_OPTION} characters`)
	if (options.some((option) => !option)) fail('an option is empty')
	if (options.some((option) => normaliseText(option) === normaliseText(answer))) fail('an option repeats the answer')
	if (new Set(options.map(normaliseText)).size < options.length) fail('two options are the same')
	switch (kind) {
		case QuestionKind.Choice:
			if (options.length !== 3) fail('a choice question needs exactly 3 wrong options')
			break
		case QuestionKind.Open:
			// Three wrong options let the same question be shown as a choice
			if (options.length !== 0 && options.length !== 3) fail('an open question takes no options or exactly 3 wrong ones')
			break
		case QuestionKind.Truths:
			if (options.length !== 2) fail('a truths question needs exactly 2 true statements in "options" (the answer is the lie)')
			break
		case QuestionKind.Number:
			if (!NUMBER.test(answer)) fail('a number question needs a number as its answer')
			if (options.length) fail('a number question takes no options')
			break
		case QuestionKind.TrueFalse:
			if (answer !== 'true' && answer !== 'false') fail('a true-false question needs "true" or "false" as its answer')
			if (options.length) fail('a true-false question takes no options')
			break
	}
}

function readSources(value: unknown, fail: (message: string) => void): string[] {
	if (!isStringList(value) || !value.length) {
		fail('"sources" needs at least one https URL')
		return []
	}
	const sources = value.map((source) => source.trim())
	for (const source of sources) if (!isHttpsUrl(source)) fail(`source ${JSON.stringify(source)} is not an https URL`)
	return sources
}

function isHttpsUrl(text: string): boolean {
	try {
		return new URL(text).protocol === 'https:'
	} catch {
		return false
	}
}

function requiredString(line: Line, field: string, fail: (message: string) => void): string {
	const value = line[field]
	if (typeof value === 'string' && value.trim()) return value.trim()
	fail(value === undefined || typeof value === 'string' ? `"${field}" is required` : `"${field}" must be text`)
	return ''
}

const optionalString = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

function refList(line: Line, field: string, required: boolean, fail: (message: string) => void): string[] {
	const value = line[field]
	if (value === undefined && !required) return []
	if (!isStringList(value) || (required && !value.length)) {
		fail(`"${field}" needs at least one ref`)
		return []
	}
	return value
}

function enumValue<T extends Record<string, string>>(values: T, line: Line, field: string, fail: (message: string) => void): T[keyof T] | undefined {
	const value = line[field]
	if (Object.values(values).includes(value as string)) return value as T[keyof T]
	fail(`"${field}" must be one of ${Object.values(values).join(', ')}`)
	return undefined
}
