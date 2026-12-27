// Real music data for La Gira: Deezer for tracks, covers and 30-second previews, and LRCLIB
// for lyrics. Both are called straight from the browser, so the pilot needs no backend:
// Deezer through JSONP (its API sends no CORS headers) and LRCLIB through fetch.
import type { MusicSource, Track } from './types'

/** Deezer editorial playlists, checked on 2026-12-26. `playlist` is the Deezer playlist id. */
export const GIRA_CATEGORIES = [
	{ name: 'Top España', playlist: 1116190041 },
	{ name: 'Éxitos de los 80', playlist: 867825522 },
	{ name: 'Éxitos de los 90', playlist: 878989033 },
	{ name: 'Éxitos de los 2000', playlist: 248297032 },
	{ name: 'Éxitos de los 2010', playlist: 14917741483 },
	{ name: 'Rock esencial', playlist: 1306931615 },
	{ name: 'Reguetón', playlist: 1273315391 },
	{ name: 'Clásicos del cine', playlist: 754776991 },
	{ name: 'Disney', playlist: 1962379246 },
	{ name: 'Eurovisión', playlist: 12593394863 },
]

const DEEZER = 'https://api.deezer.com'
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
	}
}

export const deezerMusic: MusicSource = {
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
