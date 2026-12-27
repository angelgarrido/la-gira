// What the bank needs from storage, so its logic is tested against an in-memory fake and the
// DynamoDB adapter stays a thin translation. See docs/design/question-bank.md → "The table".
import type { ArtistType, CreatedBy, Difficulty, EntityKind, QuestionKind, QuestionStatus, QueuePriority, RecordType, Topic } from './model.js'

export interface StoredEntity {
	id: string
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
	/** Entity ids of its artists (records and songs) */
	artists: string[]
	/** Entity ids of the records a song is on */
	records: string[]
}

export interface StoredQuestion {
	id: string
	/** The entity it is about */
	about: string
	/** The entities above it (a song's records and artists), so it is used when any of their songs plays */
	related: string[]
	kind: QuestionKind
	lang: string
	text: string
	/** The normalised text, to spot the same question written again */
	textKey: string
	answer: string
	options: string[]
	topic: Topic
	difficulty: Difficulty
	refersTo?: string
	timeSensitive: boolean
	sources: string[]
	sites: string[]
	/** A source is from a site that isn't on the allowed list (imports only) */
	offList: boolean
	interest: number
	status: QuestionStatus
	createdBy: CreatedBy
	model?: string
	prompt?: string
	createdAt: number
	shown: number
	asked: number
	correct: number
	likes: number
	dislikes: number
	wrong: number
}

export interface BankStore {
	/**
	 * The entity the first matching key points to (keys are pointer items: `mbid#…` and
	 * `alias#…`). An entity merged into another resolves to the one that survived.
	 */
	findEntity(keys: string[]): Promise<StoredEntity | null>
	/**
	 * One transaction: writes the entity's fields (leaving alone fields this type doesn't carry,
	 * such as a merge pointer) and makes every key point to it. It fails, writing nothing, when a
	 * key already points to another entity, so two writers can't silently make a duplicate.
	 */
	saveEntity(entity: StoredEntity, keys: string[]): Promise<void>
	/** The `textKey` of every question stored for the entity, whatever its status */
	questionKeys(entityId: string): Promise<Set<string>>
	saveQuestion(question: StoredQuestion): Promise<void>
	/** Adds the page to the inventory of sources as imported, or adds these entities to it if it is there already */
	saveSource(url: string, entityIds: string[]): Promise<void>
	queue(entityIds: string[], priority: QueuePriority): Promise<void>
}
