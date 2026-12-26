// Backend calls: create a room and join one. With no backend configured, or with ?demo in the
// address, everything runs locally with made-up music and a channel between browser tabs.
import type { Role } from './types'

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '')
export const HAS_BACKEND = !!API_URL
/** Demo mode: made-up songs and no network at all */
export const DEMO = new URLSearchParams(location.search).has('demo')
/** Without a backend the room only exists between tabs of this browser */
export const LOCAL_ROOMS = DEMO || !HAS_BACKEND

export interface Session {
	room: string
	role: Role
	token: string
}

const ROOM_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789'
const localRoomCode = () => Array.from({ length: 5 }, () => ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]).join('')

async function post<T>(path: string, body?: unknown): Promise<T> {
	let response: Response
	try {
		response = await fetch(`${API_URL}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
	} catch {
		throw new Error('No se ha podido conectar con el servidor. Comprueba la conexión.')
	}
	const data = await response.json().catch(() => ({}))
	if (!response.ok) throw new Error(data.error ?? `El servidor ha respondido con el error ${response.status}.`)
	return data as T
}

export const createRoom = (): Promise<Session> =>
	LOCAL_ROOMS ? Promise.resolve({ room: localRoomCode(), role: 'host', token: 'local' }) : post<Session>('rooms')

export const joinRoom = (room: string): Promise<Session> =>
	LOCAL_ROOMS ? Promise.resolve({ room, role: 'pad', token: 'local' }) : post<Session>(`rooms/${encodeURIComponent(room)}/join`, { role: 'pad' })
