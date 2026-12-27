// Keys that make two spellings of the same thing meet: the same song from iTunes and Deezer, the
// same page with and without tracking parameters.
import { createHash } from 'node:crypto'
import type { EntityKind } from './model.js'

/** Lowercase, no Latin accents, no punctuation, single spaces */
export function normaliseText(text: string): string {
	return text
		.normalize('NFD')
		// Only the Latin accents: the marks of other scripts (a Devanagari virama, a Japanese
		// dakuten) are part of the letter, and dropping them would make different titles meet
		.replace(/[̀-ͯ]/g, '')
		.normalize('NFC')
		.toLowerCase()
		.replace(/[’']/g, '')
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
		.trim()
}

// Catalogue decorations that don't make a different song: "- Single", "(Remastered 2011)",
// "- Radio Edit", "(Live)", "(Live at …)", "(feat. X)" and "feat. X". Each keyword must be the
// whole decoration, so "(Live Forever)" or "Feather" stay part of the title: wrongly merging two
// songs mixes their questions, while wrongly splitting one only leaves a duplicate to merge later.
// "(with X)" is left alone for the same reason: it is also the start of real titles.
const REMASTER = String.raw`remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?`
const LIVE = String.raw`live(?:\s+(?:at|in|from)\s.*)?`
const IN_BRACKETS = new RegExp(String.raw`\s*[([](?:(?:feat\.?|ft\.)\s[^)\]]*|${REMASTER}|live(?:\s+(?:at|in|from)\s[^)\]]*)?|radio edit)[)\]]`, 'gi')
const SUFFIX_AFTER_DASH = new RegExp(String.raw`\s+-\s+(?:single|ep|${REMASTER}|radio edit|${LIVE}|version|mono|stereo)$`, 'i')
const TRAILING_FEAT = /\s+(?:feat\.|ft\.)\s.*$/i

export function normaliseName(name: string): string {
	const normalised = normaliseText(name.replace(IN_BRACKETS, '').replace(SUFFIX_AFTER_DASH, '').replace(TRAILING_FEAT, ''))
	// A name made only of symbols ("!!!") would become empty and every such artist would meet
	return normalised || name.trim().toLowerCase()
}

/**
 * The alias of an artist, or of a song or record by that artist. The kind is part of the key: a
 * title track and the record named after it («Motomami») are two entities.
 */
export function aliasKey(kind: EntityKind, artist: string, title?: string): string {
	const names = title === undefined ? normaliseName(artist) : `${normaliseName(artist)}|${normaliseName(title)}`
	return `alias#${kind}#${names}`
}

// Only parameters that never select a different page ("ref" sometimes does, so it stays)
/** The pointer from a MusicBrainz id to our entity: looked up like an alias, so no index or scan is needed */
export const mbidKey = (mbid: string) => `mbid#${mbid}`

const TRACKING = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid|igshid)$/i

/** One spelling per page: https, host without www, no fragment, no tracking, sorted parameters, no trailing slash. Null when it isn't a web URL. */
export function cleanUrl(url: string): string | null {
	let parsed: URL
	try {
		parsed = new URL(url)
	} catch {
		return null
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
	const params = [...parsed.searchParams].filter(([key]) => !TRACKING.test(key)).sort(([a], [b]) => a.localeCompare(b))
	const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
	const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname
	const query = params.length ? `?${new URLSearchParams(params)}` : ''
	return `https://${host}${path}${query}`
}

/** The inventory key of a page */
export function sourceKey(url: string): string {
	return `source#${createHash('sha256').update(cleanUrl(url) ?? url).digest('hex')}`
}

/** The host, not the registrable domain: es.wikipedia.org and en.wikipedia.org count as two sites */
export function siteOf(url: string): string {
	return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
}
