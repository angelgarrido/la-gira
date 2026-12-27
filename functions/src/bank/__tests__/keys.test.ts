import { describe, expect, it } from 'vitest'
import { aliasKey, cleanUrl, normaliseName, siteOf, sourceKey } from '../keys.js'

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
	])('%s → %s', (name, expected) => {
		expect(normaliseName(name)).toBe(expected)
	})
})

describe('aliasKey', () => {
	it('joins artist and title so the same song from two catalogues gets one key', () => {
		expect(aliasKey('ROSALÍA', 'DESPECHÁ')).toBe(aliasKey('Rosalía', 'Despechá - Single'))
		expect(aliasKey('Rosalía', 'Despechá')).toBe('alias#rosalia|despecha')
	})

	it('keys an artist on its own', () => {
		expect(aliasKey('Rosalía')).toBe('alias#rosalia')
	})
})

describe('cleanUrl', () => {
	it.each([
		['https://www.Hola.com/musica/rosalia/?utm_source=x&fbclid=y#top', 'https://hola.com/musica/rosalia'],
		['https://hola.com/musica/rosalia', 'https://hola.com/musica/rosalia'],
		['http://hola.com/a/', 'https://hola.com/a'],
		['https://hola.com/?b=2&a=1', 'https://hola.com/?a=1&b=2'],
		['https://hola.com/', 'https://hola.com/'],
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
	})
})

describe('siteOf', () => {
	it('is the host without www', () => {
		expect(siteOf('https://www.hola.com/a')).toBe('hola.com')
		expect(siteOf('https://es.wikipedia.org/wiki/Rosalía')).toBe('es.wikipedia.org')
	})
})
