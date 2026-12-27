import { describe, expect, it } from 'vitest'
import { aliasKey, cleanUrl, normaliseName, siteOf, sourceKey } from '../keys.js'
import { EntityKind } from '../model.js'

describe('normaliseName', () => {
	it.each([
		['Despechá', 'despecha'],
		['DESPECHÁ', 'despecha'],
		['Despechá - Single', 'despecha'],
		['Bohemian Rhapsody - Remastered 2011', 'bohemian rhapsody'],
		['Bohemian Rhapsody (Remastered 2011)', 'bohemian rhapsody'],
		['Quevedo: Bzrp Music Sessions, Vol. 52', 'quevedo bzrp music sessions vol 52'],
		['La Bachata (feat. Someone)', 'la bachata'],
		['Pepas feat. Someone', 'pepas'],
		['Hips Don’t Lie - Radio Edit', 'hips dont lie'],
		['Mañana  es   otro día', 'manana es otro dia'],
		['Live and Let Die', 'live and let die'],
		['Hotel California (Live)', 'hotel california'],
		['Hotel California (Live at the Forum)', 'hotel california'],
		['Hotel California - Live at the Forum', 'hotel california'],
		['Hotel California - Live', 'hotel california'],
		['Despechá - Version', 'despecha'],
	])('%s → %s', (name, expected) => {
		expect(normaliseName(name)).toBe(expected)
	})

	it.each([
		['Love (Without You)', 'love without you'],
		['Hey (Live Forever)', 'hey live forever'],
		['Mama (Feather)', 'mama feather'],
		['Song [Withered]', 'song withered'],
		['Song (With or Without You)', 'song with or without you'],
		['Heroes - Live Forever', 'heroes live forever'],
		['Stand by Me - Version Originale', 'stand by me version originale'],
		['Something ft Nobody Else', 'something ft nobody else'],
		['Feat of Clay', 'feat of clay'],
	])('keeps the words that are part of the title: %s → %s', (name, expected) => {
		expect(normaliseName(name)).toBe(expected)
	})

	it('keeps the marks that non-Latin scripts need, so different titles stay different', () => {
		expect(normaliseName('नमस्ते')).toBe('नमस्ते')
		expect(normaliseName('か')).not.toBe(normaliseName('が'))
	})

	it.each(['!!!', '∆', '$'])('never turns a name made of symbols into nothing: %s', (name) => {
		expect(normaliseName(name)).toBe(name)
	})
})

describe('aliasKey', () => {
	it('joins artist and title so the same song from two catalogues gets one key', () => {
		expect(aliasKey(EntityKind.Song, 'ROSALÍA', 'DESPECHÁ')).toBe(aliasKey(EntityKind.Song, 'Rosalía', 'Despechá - Single'))
		expect(aliasKey(EntityKind.Song, 'Rosalía', 'Despechá')).toBe('alias#song#rosalia|despecha')
	})

	it('keys an artist on its own', () => {
		expect(aliasKey(EntityKind.Artist, 'Rosalía')).toBe('alias#artist#rosalia')
	})

	it('keeps a title track apart from the record it is named after', () => {
		expect(aliasKey(EntityKind.Song, 'Rosalía', 'Motomami')).not.toBe(aliasKey(EntityKind.Record, 'Rosalía', 'Motomami'))
	})
})

describe('cleanUrl', () => {
	it.each([
		['https://www.Hola.com/musica/rosalia/?utm_source=x&fbclid=y#top', 'https://hola.com/musica/rosalia'],
		['https://hola.com/musica/rosalia', 'https://hola.com/musica/rosalia'],
		['http://hola.com/a/', 'https://hola.com/a'],
		['https://hola.com/?b=2&a=1', 'https://hola.com/?a=1&b=2'],
		['https://hola.com/', 'https://hola.com/'],
		['https://hola.com/a?ref=2&utm_source=x', 'https://hola.com/a?ref=2'],
		['https://hola.com/a?id=1', 'https://hola.com/a?id=1'],
	])('%s → %s', (url, expected) => {
		expect(cleanUrl(url)).toBe(expected)
	})

	it.each(['ftp://hola.com/a', 'javascript:alert(1)', 'not a url', ''])('refuses %s', (url) => {
		expect(cleanUrl(url)).toBeNull()
	})
})

describe('sourceKey', () => {
	it('gives two spellings of the same page one key', () => {
		expect(sourceKey('https://www.hola.com/a/?utm_medium=b')).toBe(sourceKey('https://hola.com/a'))
		expect(sourceKey('https://hola.com/a')).toMatch(/^source#[0-9a-f]{64}$/)
	})

	it('gives different pages different keys', () => {
		expect(sourceKey('https://hola.com/a')).not.toBe(sourceKey('https://hola.com/b'))
		expect(sourceKey('https://hola.com/a?id=1')).not.toBe(sourceKey('https://hola.com/a?id=2'))
	})
})

describe('siteOf', () => {
	it('is the host without www', () => {
		expect(siteOf('https://www.hola.com/a')).toBe('hola.com')
		expect(siteOf('https://es.wikipedia.org/wiki/Rosalía')).toBe('es.wikipedia.org')
	})
})
