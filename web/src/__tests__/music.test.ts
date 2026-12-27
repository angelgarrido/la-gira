import { describe, expect, it } from 'vitest'
import { GIRA_CATEGORIES, ITUNES_CATEGORIES, fromItunesEntry, safeLink } from '../music'
import { MusicProvider } from '../types'

/** One entry of an iTunes «top songs» feed, trimmed to the fields La Gira reads */
const entry = {
	'im:name': { label: "Sweet Child O' Mine" },
	'im:artist': { label: "Guns N' Roses" },
	'im:collection': { 'im:name': { label: 'Appetite For Destruction' } },
	'im:image': [{ label: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/aa/cover.jpg/170x170bb.png' }],
	'im:releaseDate': { label: '1987-07-21T00:00:00-07:00' },
	id: { label: 'https://music.apple.com/es/album/sweet-child-o-mine/1377826053?i=1377826892&uo=2', attributes: { 'im:id': '1377826892' } },
	link: [
		{ attributes: { rel: 'alternate', href: 'https://music.apple.com/es/album/sweet-child-o-mine/1377826053?i=1377826892&uo=2' } },
		{ attributes: { rel: 'enclosure', 'im:assetType': 'preview', href: 'https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a' } },
	],
}

describe('iTunes feed entries', () => {
	it('become tracks with a big cover, the preview, the year and the link to the song', () => {
		expect(fromItunesEntry(entry)).toEqual({
			id: 1377826892,
			title: "Sweet Child O' Mine",
			artist: "Guns N' Roses",
			album: 'Appetite For Destruction',
			cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/aa/cover.jpg/600x600bb.jpg',
			artistPicture: '',
			preview: 'https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a',
			year: 1987,
			link: 'https://music.apple.com/es/album/sweet-child-o-mine/1377826053?i=1377826892&uo=2',
			provider: MusicProvider.ITunes,
		})
	})

	it('are skipped without a preview', () => {
		expect(fromItunesEntry({ ...entry, link: [entry.link[0]] })).toBeNull()
	})

	it('every iTunes category has a name', () => {
		for (const category of ITUNES_CATEGORIES) expect(category.name.length).toBeGreaterThan(0)
	})
})

describe('Deezer categories', () => {
	it('each has its own name and its own playlist', () => {
		expect(new Set(GIRA_CATEGORIES.map((category) => category.name)).size).toBe(GIRA_CATEGORIES.length)
		expect(new Set(GIRA_CATEGORIES.map((category) => category.playlist)).size).toBe(GIRA_CATEGORIES.length)
	})

	it('a new game starts with Spanish music, not the chart of what is popular today', () => {
		expect(GIRA_CATEGORIES[0].name).toBe('Clásicos españoles')
	})
})

describe('links to the song', () => {
	it.each([
		['https://music.apple.com/es/album/x/1?i=2', 'https://music.apple.com/es/album/x/1?i=2'],
		['https://www.deezer.com/track/3135556', 'https://www.deezer.com/track/3135556'],
		['http://music.apple.com/es/album/x', undefined],
		['javascript:alert(1)', undefined],
		['https://evil.example/music.apple.com', undefined],
		[undefined, undefined],
	])('%s → %s', (given, expected) => {
		expect(safeLink(given)).toBe(expected)
	})
})
