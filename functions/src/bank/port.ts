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
	/** By MusicBrainz id first, then by alias */
	findEntity(mbid: string | undefined, alias: string): Promise<StoredEntity | null>
	/** Writes the entity whole and adds the aliases that don't point anywhere yet */
	saveEntity(entity: StoredEntity, aliases: string[]): Promise<void>
	/** The `textKey` of every question stored for the entity, whatever its status */
	questionKeys(entityId: string): Promise<Set<string>>
	saveQuestion(question: StoredQuestion): Promise<void>
	/** Adds the page to the inventory of sources as imported, unless it is there already */
	saveSource(url: string, entityIds: string[]): Promise<void>
	queue(entityIds: string[], priority: QueuePriority): Promise<void>
}
