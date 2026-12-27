// Keys that make two spellings of the same thing meet: the same song from iTunes and Deezer, the
// same page with and without tracking parameters.
import { createHash } from 'node:crypto'

/** Lowercase, no accents, no punctuation, single spaces */
export function normaliseText(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[’']/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()
}

// Catalogue decorations that don't make a different song: "- Single", "(Remastered 2011)",
// "- Radio Edit", "(Live)", "(feat. X)" and "feat. X"
const SUFFIX_AFTER_DASH = /\s+-\s+(single|ep|remaster(ed)?\b.*|\d{4} remaster.*|radio edit|live\b.*|edit|version\b.*|mono|stereo)$/i
const IN_BRACKETS = /\s*[([](feat\.?|ft\.?|with|remaster(ed)?|live|radio edit|\d{4} remaster)[^)\]]*[)\]]/gi
const TRAILING_FEAT = /\s+(feat\.?|ft\.?)\s.*$/i

export function normaliseName(name: string): string {
	return normaliseText(name.replace(IN_BRACKETS, '').replace(SUFFIX_AFTER_DASH, '').replace(TRAILING_FEAT, ''))
}

/** The alias of an artist, or of a song or record by that artist */
export function aliasKey(artist: string, title?: string): string {
	return title === undefined ? `alias#${normaliseName(artist)}` : `alias#${normaliseName(artist)}|${normaliseName(title)}`
}

const TRACKING = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|igshid)$/i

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

export function siteOf(url: string): string {
	return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
}
