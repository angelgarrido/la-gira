// Made-up music for demo mode and for the engine tests: no network, no real songs.
import type { MusicSource, Track } from './types'

const TITLES = ['Noche de Verbena', 'Corazón de Lata', 'El Último Tren', 'Bailando en la Cocina', 'Luces de Neón', 'Mar de Fondo',
	'Sábado Eterno', 'Calle Sin Salida', 'Azúcar y Limón', 'Vuelve Mañana', 'Radio Pirata', 'Cien Balcones',
	'Tormenta de Agosto', 'Zapatos Nuevos', 'La Vecina del Quinto', 'Sin Cobertura', 'Verano en Obras', 'Domingo de Resaca',
	'Polvo de Estrellas', 'Autobús Nocturno', 'Besos de Papel', 'Pan con Tomate', 'El Baile del Tío', 'Semáforo en Ámbar']
const ARTISTS = ['Los Figurantes', 'Marta y los Cables', 'Banda Ancha', 'El Dúo Estático', 'Carmen Voltios', 'Trío Calavera']

const LYRIC_PARTS = ['Camino despacio por la avenida vacía', 'Cuento las farolas hasta llegar a tu portal', 'Suena una guitarra detrás de la ventana',
	'Nadie me espera pero sigo bailando', 'Guardo en el bolsillo una canción sin terminar', 'Mañana prometo aprender a cantar',
	'Las vecinas aplauden desde el balcón', 'Y el verano se queda un ratito más']

export const DEMO_TRACKS: Track[] = TITLES.map((title, i) => ({
	id: i + 1,
	title,
	artist: ARTISTS[i % ARTISTS.length],
	album: i % 3 === 0 ? title : `Grandes Éxitos Vol. ${1 + (i % 4)}`,
	cover: demoImage(`demo:${i + 1}:cover`),
	artistPicture: demoImage(`demo:${(i % ARTISTS.length) + 50}:artist`),
	preview: `demo:tone:${i + 1}`,
	year: 1978 + ((i * 7) % 45),
}))

/** A generated SVG for a `demo:id:variant` path, so demo mode needs no image files */
export function demoImage(path: string): string {
	const [, id, variant] = path.split(':')
	const hue = (Number(id) * 47 + variant.length * 23) % 360
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 65% 34%)"/><stop offset="1" stop-color="hsl(${(hue + 90) % 360} 70% 16%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="${70 + (hue % 150)}" cy="${80 + (hue % 90)}" r="52" fill="hsl(${(hue + 180) % 360} 80% 62% / .75)"/><rect x="${30 + (hue % 100)}" y="200" width="170" height="52" rx="8" fill="hsl(${(hue + 40) % 360} 60% 52% / .55)"/><path d="M0 ${150 + (hue % 60)} L300 ${90 + (hue % 80)}" stroke="hsl(${(hue + 250) % 360} 90% 70% / .6)" stroke-width="14"/></svg>`
	return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** Track ids without lyrics, to exercise the fallbacks */
const NO_LYRICS = (id: number) => id % 5 === 0

export const demoMusic: MusicSource = {
	tracks: async () => DEMO_TRACKS.map((track) => ({ ...track })),
	resolve: async (track) => track,
	lyrics: async (track) => (NO_LYRICS(track.id) ? null : LYRIC_PARTS.map((line, i) => (i === 0 ? `${line} (${track.title.toLowerCase()})` : line))),
}
