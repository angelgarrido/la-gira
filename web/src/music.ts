// Real music data for La Gira: Deezer or iTunes for tracks, covers and 30-second previews (the
// host picks one in the lobby), and LRCLIB for lyrics. All are called straight from the browser,
// so the pilot needs no backend: Deezer through JSONP (its API sends no CORS headers), iTunes and
// LRCLIB through fetch.
import { MusicProvider, type MusicSource, type Track } from './types'

/**
 * Deezer playlists, checked on 2026-12-27; `playlist` is the Deezer playlist id. Spanish music comes
 * first because that is what the owner's groups play. Deezer's editors have no Spanish lists by decade,
 * so those are public playlists made by users: one can disappear, and then Deezer says it has no such
 * list. «Lo que suena ahora en España» is the Top Spain chart, so it is whatever is popular there today,
 * from anywhere.
 */
export const GIRA_CATEGORIES = [
	{ name: 'Clásicos españoles', playlist: 16020908183 },
	{ name: 'España: los 80', playlist: 15907967123 },
	{ name: 'España: los 90', playlist: 15915687863 },
	{ name: 'España: los 2000', playlist: 15793967841 },
	{ name: 'Pop y rock español 2000-2010', playlist: 13616344481 },
	{ name: 'Lo que suena ahora en España', playlist: 1116190041 },
	{ name: 'Internacional: los 80', playlist: 867825522 },
	{ name: 'Internacional: los 90', playlist: 878989033 },
	{ name: 'Internacional: los 2000', playlist: 248297032 },
	{ name: 'Internacional: los 2010', playlist: 14917741483 },
	{ name: 'Rock internacional', playlist: 1306931615 },
	{ name: 'Reguetón', playlist: 1273315391 },
	{ name: 'Clásicos del cine', playlist: 754776991 },
	{ name: 'Disney', playlist: 1962379246 },
	{ name: 'Eurovisión', playlist: 12593394863 },
]

/**
 * iTunes «top songs» charts for Spain, by genre (`genre` is the iTunes genre id; 0 is all genres),
 * checked on 2026-12-27. iTunes has no editorial playlists like Deezer's, so there are no decades.
 */
export const ITUNES_CATEGORIES = [
	{ name: 'Lo que suena ahora en España', genre: 0 },
	{ name: 'Pop', genre: 14 },
	{ name: 'Rock', genre: 21 },
	{ name: 'Latino', genre: 12 },
	{ name: 'Dance', genre: 17 },
	{ name: 'Hip hop y rap', genre: 18 },
	{ name: 'Alternativa', genre: 20 },
	{ name: 'Bandas sonoras', genre: 16 },
	{ name: 'Infantil', genre: 4 },
]

export const CATEGORY_NAMES: Record<MusicProvider, string[]> = {
	[MusicProvider.Deezer]: GIRA_CATEGORIES.map((category) => category.name),
	[MusicProvider.ITunes]: ITUNES_CATEGORIES.map((category) => category.name),
}

const ITUNES_RSS = 'https://itunes.apple.com/es/rss/topsongs/limit=100'
const DEEZER = 'https://api.deezer.com'
/** Hosts a «buy or hear it» link may point to: the data comes from the network, so nothing else gets through */
const LINK_HOSTS = ['music.apple.com', 'itunes.apple.com', 'www.deezer.com']

export function safeLink(url: unknown): string | undefined {
	if (typeof url !== 'string') return undefined
	try {
		const parsed = new URL(url)
		return parsed.protocol === 'https:' && LINK_HOSTS.includes(parsed.hostname) ? url : undefined
	} catch {
		return undefined
	}
}

/** One entry of an iTunes top-songs feed as a track, or null when it has no preview to play */
export function fromItunesEntry(entry: any): Track | null {
	const links: any[] = Array.isArray(entry?.link) ? entry.link : [entry?.link]
	const preview = links.find((link) => link?.attributes?.['im:assetType'] === 'preview')?.attributes?.href
	if (!preview) return null
	const images: any[] = entry['im:image'] ?? []
	const cover = String(images.at(-1)?.label ?? '').replace(/\/\d+x\d+bb\.\w+$/, '/600x600bb.jpg')
	const released = String(entry['im:releaseDate']?.label ?? '')
	return {
		id: Number(entry.id?.attributes?.['im:id']),
		title: entry['im:name']?.label ?? '',
		artist: entry['im:artist']?.label ?? '',
		album: entry['im:collection']?.['im:name']?.label ?? '',
		cover,
		artistPicture: '',
		preview,
		year: /^\d{4}/.test(released) ? Number(released.slice(0, 4)) : undefined,
		link: safeLink(entry.id?.label),
		provider: MusicProvider.ITunes,
	}
}

const LRCLIB = 'https://lrclib.net/api'
// LRCLIB asks every client to identify itself; browsers can't set User-Agent, so it accepts this header
const LRCLIB_CLIENT = 'La Gira (https://github.com/angelgarrido/la-gira)'
const JSONP_TIMEOUT_MS = 12000
let jsonpCounter = 0

function jsonp(url: string): Promise<any> {
	return new Promise((resolve, reject) => {
		const callback = `__deezer${++jsonpCounter}`
		const script = document.createElement('script')
		const finish = (settle: () => void) => {
			clearTimeout(timer)
			delete (window as any)[callback]
			script.remove()
			settle()
		}
		const fail = () => finish(() => reject(new Error('No se ha podido conectar con Deezer. Comprueba la conexión.')))
		const timer = setTimeout(fail, JSONP_TIMEOUT_MS)
		;(window as any)[callback] = (data: any) => finish(() => (data?.error ? reject(new Error('Deezer no ha devuelto esa lista.')) : resolve(data)))
		script.onerror = fail
		script.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${callback}`
		document.head.append(script)
	})
}

function toTrack(raw: any): Track {
	return {
		id: raw.id,
		title: raw.title_short || raw.title,
		artist: raw.artist?.name ?? '',
		album: raw.album?.title ?? '',
		cover: raw.album?.cover_xl || raw.album?.cover_big || '',
		artistPicture: raw.artist?.picture_xl || raw.artist?.picture_big || '',
		preview: raw.preview ?? '',
		year: raw.release_date ? Number(String(raw.release_date).slice(0, 4)) : undefined,
		link: safeLink(raw.link),
		provider: MusicProvider.Deezer,
	}
}

const deezer: Omit<MusicSource, 'lyrics'> = {
	async tracks(category) {
		const playlist = GIRA_CATEGORIES[category]?.playlist ?? GIRA_CATEGORIES[0].playlist
		const data = await jsonp(`${DEEZER}/playlist/${playlist}/tracks?limit=100`)
		return (data.data ?? []).filter((raw: any) => raw.readable && raw.preview).map(toTrack)
	},
	async resolve(track) {
		const fresh = toTrack(await jsonp(`${DEEZER}/track/${track.id}`))
		// The track endpoint drops the big artist picture the playlist gave us: keep it
		return { ...track, preview: fresh.preview || track.preview, year: fresh.year ?? track.year }
	},
}

async function itunesTracks(category: number): Promise<Track[]> {
	const genre = ITUNES_CATEGORIES[category]?.genre ?? 0
	let response: Response
	try {
		response = await fetch(genre ? `${ITUNES_RSS}/genre=${genre}/json` : `${ITUNES_RSS}/json`)
	} catch {
		throw new Error('No se ha podido conectar con iTunes. Comprueba la conexión.')
	}
	if (!response.ok) throw new Error('iTunes no ha devuelto esa lista.')
	const data = await response.json()
	const entries = data?.feed?.entry
	return (Array.isArray(entries) ? entries : entries ? [entries] : []).map(fromItunesEntry).filter((track): track is Track => !!track)
}

/** The music the real game uses: each track remembers its provider, so a fresh preview comes from the same place */
export const realMusic: MusicSource = {
	tracks: (category, provider) => (provider === MusicProvider.ITunes ? itunesTracks(category) : deezer.tracks(category, provider)),
	// iTunes preview links don't expire, so there is nothing to refresh
	resolve: (track) => (track.provider === MusicProvider.ITunes ? Promise.resolve(track) : deezer.resolve(track)),
	async lyrics(track) {
		try {
			const query = new URLSearchParams({ artist_name: track.artist, track_name: track.title })
			const response = await fetch(`${LRCLIB}/get?${query}`, { headers: { 'Lrclib-Client': LRCLIB_CLIENT } })
			if (!response.ok) return null
			const data = await response.json()
			return data.plainLyrics ? String(data.plainLyrics).split('\n') : null
		} catch {
			return null
		}
	},
}
