// The sites the pipeline may read: their robots.txt does not shut out AI agents (checked on
// 2026-12-27; terms of use not read yet). The admin will be able to change the list; this is
// where it starts. See docs/design/question-bank.md → "Sites".
import { siteOf } from './keys.js'

export const ALLOWED_SITES: readonly string[] = [
	'es.wikipedia.org', 'en.wikipedia.org', 'allmusic.com', 'setlist.fm', 'songfacts.com',
	'lahiguera.net', 'efeeme.com', 'mondosonoro.com', 'muzikalia.com', 'mariskalrock.com', 'es.rollingstone.com', 'remezcla.com',
	'rtve.es', 'europafm.com', 'ondacero.es', 'europapress.es',
	'hola.com', 'bekia.es', 'telecinco.es', 'lavozdegalicia.es', 'infobae.com', 'clarin.com',
]

export const isAllowedSite = (site: string, allowed: readonly string[] = ALLOWED_SITES) => allowed.includes(site)

/** The site of each URL, in order and without repeats */
export const sitesOf = (urls: string[]) => [...new Set(urls.map(siteOf))]
