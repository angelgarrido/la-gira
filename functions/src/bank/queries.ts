// Search queries for one entity, built by code from templates, never by the LLM, so the search
// only ever looks for what we asked. See docs/design/question-bank.md → "Steps".
import { EntityKind } from './model.js'

/** Each query is one paid search: kept small on purpose */
export const MAX_QUERIES = 4

export interface QueryTarget {
	kind: EntityKind
	name: string
	/** The artist of a song or record */
	artist?: string
	lang?: string
}

// {name} and {artist} are already quoted; {artist} disappears when there is none
const SPANISH: Record<EntityKind, string[]> = {
	[EntityKind.Artist]: ['{name} curiosidades', '{name} anécdotas', '{name} polémica', '{name} entrevista'],
	[EntityKind.Record]: ['{name} {artist} historia del disco', '{name} {artist} grabación curiosidades'],
	[EntityKind.Song]: ['{name} {artist} historia de la canción', '{name} {artist} curiosidades'],
}
const ENGLISH: Record<EntityKind, string[]> = {
	[EntityKind.Artist]: ['{name} interview', '{name} facts'],
	[EntityKind.Record]: ['{name} {artist} album recording story', '{name} {artist} making of'],
	[EntityKind.Song]: ['{name} {artist} song meaning interview', '{name} {artist} behind the song'],
}

const quoted = (text: string) => `"${text.replace(/"/g, '').replace(/\s+/g, ' ').trim()}"`

export function buildQueries({ kind, name, artist, lang }: QueryTarget): string[] {
	const spanish = SPANISH[kind]
	// Not Spanish, or unknown: alternate Spanish and English, so both presses are searched
	const templates = lang === 'es' ? spanish : interleave(spanish, ENGLISH[kind])
	return templates.slice(0, MAX_QUERIES).map((template) =>
		// Replacer functions, so a "$" in a name (Ke$ha) is taken literally, not as a pattern
		template.replace('{name}', () => quoted(name)).replace(' {artist}', () => (artist ? ` ${quoted(artist)}` : '')),
	)
}

function interleave(a: string[], b: string[]): string[] {
	const out: string[] = []
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		if (a[i]) out.push(a[i])
		if (b[i]) out.push(b[i])
	}
	return out
}
