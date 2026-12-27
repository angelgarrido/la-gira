// Backend calls: create a room and join one. With no backend configured, or with ?demo in the
// address, everything runs locally with made-up music and a channel between browser tabs.
import { AdminAction, type Role, RoomStatus } from './types'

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

async function post<T>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
	return request<T>('POST', path, { body: JSON.stringify(body ?? {}), headers: { 'content-type': 'application/json', ...headers } })
}

async function request<T>(method: 'GET' | 'POST', path: string, init: { body?: string; headers?: Record<string, string> } = {}): Promise<T> {
	let response: Response
	try {
		response = await fetch(`${API_URL}/${path}`, { method, ...init })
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

/** Whether the admin closed a room. Asked before believing a «closed» notice, which any pad could fake */
export async function roomIsClosed(room: string): Promise<boolean> {
	if (LOCAL_ROOMS) return false
	const { status } = await request<{ status: RoomStatus }>('GET', `rooms/${encodeURIComponent(room)}`)
	return status === RoomStatus.Closed
}

// ── Admin (needs the deployed backend and the admin key) ─────────────────────

export interface AdminRoom {
	code: string
	status: RoomStatus
	/** Seconds since the epoch */
	createdAt: number
}

export const adminRooms = (key: string) => request<{ rooms: AdminRoom[] }>('GET', 'admin/rooms', { headers: { 'x-admin-key': key } }).then((data) => data.rooms)

export const adminAct = (key: string, room: string, action: AdminAction) =>
	post<{ ok: true }>(`admin/rooms/${encodeURIComponent(room)}/${action}`, {}, { 'x-admin-key': key })
