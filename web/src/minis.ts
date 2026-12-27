// The minigames of the pilot: what each is called and how it is explained on screen.
import { PlayMode, type MiniId } from './types'

export interface MiniInfo {
	name: string
	how: string
	/** `buzz`: everyone at once, first to hit the buzzer answers. `act`: someone performs. */
	type: 'buzz' | 'act'
}

export const MINIS: Record<MiniId, MiniInfo> = {
	fragmento: { name: 'Fragmento relámpago', type: 'buzz', how: 'Suena 1 segundo de una canción. Si nadie la sabe, 3 y luego 5. Cuanto antes, más puntos.' },
	portada: { name: 'Portada oculta', type: 'buzz', how: 'Una portada o un artista aparece tapado y se va descubriendo. Decid de quién es.' },
	letra: { name: 'Adivina la letra', type: 'buzz', how: 'Faltan palabras en la letra. Quien pulse tiene que decirla entera.' },
	quiz: { name: 'Quiz relámpago', type: 'buzz', how: 'Una pregunta rápida sobre una canción o un artista.' },
	duelo: { name: 'Duelo', type: 'buzz', how: 'Dos jugadores al azar, cara a cara: solo ellos pueden pulsar. El resto hace de jurado.' },
	linea: { name: 'Línea de tiempo', type: 'buzz', how: 'Salen cuatro canciones. Quien pulse las ordena en voz alta, de la más antigua a la más nueva.' },
	tararea: { name: 'Tararea y adivina', type: 'act', how: 'A alguien le toca tararear una canción, sin letra, para que la adivinen.' },
	mimica: { name: 'Mímica', type: 'act', how: 'Sin hablar ni cantar: mímica del título de la canción o del grupo.' },
	dibuja: { name: 'Dibuja el título', type: 'act', how: 'Alguien dibuja el título y el resto intenta adivinarlo.' },
	recitala: { name: 'Recítala', type: 'act', how: 'Alguien recita la letra como un poema dramático, sin cantar.' },
}

export const MINI_IDS = Object.keys(MINIS) as MiniId[]

/** Acting minigames are played in teams from this many players on */
export const TEAM_MIN_PLAYERS = 4

/** Drawing is never in teams: there is one canvas, so two teams can't draw at once */
export function playsInTeams(id: MiniId, players: number) {
	return MINIS[id].type === 'act' && id !== 'dibuja' && players >= TEAM_MIN_PLAYERS
}

export function playMode(id: MiniId, players: number): PlayMode {
	if (id === 'duelo') return PlayMode.Duel
	if (MINIS[id].type === 'buzz') return PlayMode.Solo
	return playsInTeams(id, players) ? PlayMode.Teams : PlayMode.Together
}

export const PLAY_MODE_LABELS: Record<PlayMode, string> = {
	[PlayMode.Solo]: 'Cada uno por su cuenta',
	[PlayMode.Duel]: 'Cara a cara',
	[PlayMode.Teams]: 'Por equipos',
	[PlayMode.Together]: 'Todos juntos',
}
