// Player identity: a colour, a character and a funny stage name by default (it can be changed).
import { CHARACTERS } from './characters'

export const PLAYER_COLORS = ['#ff5d5d', '#4da3ff', '#3ecf8e', '#c77dff', '#ffb347', '#ff7ac6', '#5fe0d8', '#d6e04a']
/** Characters to choose from (see `characters.ts`) */
export const AVATARS: string[] = [...CHARACTERS]

const STAGE_NAMES = [
	'Lola Decibelios', 'DJ Sobremesa', 'El Niño del Bis', 'Paca Estribillo', 'MC Siesta', 'Tito Falsete',
	'La Reina del Bombo', 'Rita Vinilo', 'Rayo Autotune', 'Charo Compás', 'El Barítono Tímido', 'Súper Triángulo',
	'Marisa Maracas', 'Don Desafino', 'Kiko Corchea', 'La Sorda del Coro', 'Nacho Redoble', 'Vicky Gallos',
]

export function pickUnused<T>(all: T[], used: T[], random: () => number): T {
	const free = all.filter((item) => !used.includes(item))
	const from = free.length ? free : all
	return from[Math.floor(random() * from.length)]
}

export const stageName = (used: string[], random: () => number) => pickUnused(STAGE_NAMES, used, random)
export const freshAvatar = (used: string[], random: () => number) => pickUnused(AVATARS, used, random)
