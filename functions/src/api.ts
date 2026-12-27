// Minimal API behind a Function URL: create a room, join one, and the admin's room list. The
// backend signs room tokens and keeps one entry per room in a table (see `store.ts`), so the
// admin can list, close and block rooms; game state never leaves the host screen.
import { randomInt } from 'node:crypto'
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda'
import { Resource } from 'sst'
import { announceClosed } from './notify.js'
import { AdminActionKind, ROOM_TTL_SECONDS, RoomStatus, adminRoute, isAdminKey, roomVerdict } from './rooms.js'
import { blockCode, closeRoom, createRoom, getRoom, isBlocked, listRooms } from './store.js'
import { type Role, isRoomCode, newRoomCode, signToken } from './token.js'

const JOIN_ROLES: Role[] = ['pad', 'viewer']
/** Room codes are drawn at random; this many collisions in a row means something else is wrong */
const CODE_TRIES = 5

const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
	statusCode,
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify(body),
})

function issue(room: string, role: Role) {
	// The same lifetime as the room's entry in the table, so a closed room outlives every token of it
	const exp = Math.floor(Date.now() / 1000) + ROOM_TTL_SECONDS
	return { room, role, token: signToken({ room, role, exp }, Resource.SecretRoomTokenKey.value) }
}

/** Role asked for in the body; an unreadable body is treated as a pad */
function requestedRole(body: string | undefined): Role {
	try {
		return (JSON.parse(body || '{}') as { role?: Role }).role ?? 'pad'
	} catch {
		return 'pad'
	}
}

async function newRoom(): Promise<APIGatewayProxyResultV2> {
	for (let attempt = 0; attempt < CODE_TRIES; attempt++) {
		const room = newRoomCode(randomInt)
		if (await createRoom(room)) return json(200, issue(room, 'host'))
	}
	return json(503, { error: 'No se ha podido crear la sala. Inténtalo otra vez.' })
}

async function admin(event: APIGatewayProxyEventV2, method: string, path: string): Promise<APIGatewayProxyResultV2 | null> {
	const route = adminRoute(method, path)
	if (!route) return path.startsWith('admin/') ? json(404, { error: 'No encontrado' }) : null
	// A custom header, not Authorization: the Function URL's CORS wildcard doesn't cover Authorization
	if (!isAdminKey(event.headers['x-admin-key'], Resource.SecretAdminKey.value)) return json(401, { error: 'Clave de administración no válida' })
	if (route.action === AdminActionKind.List) return json(200, { rooms: await listRooms() })
	await closeRoom(route.room)
	if (route.action === AdminActionKind.Block) await blockCode(route.room)
	await announceClosed(route.room)
	return json(200, { ok: true })
}

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
	const method = event.requestContext.http.method
	const path = event.rawPath.replace(/^\/+|\/+$/g, '')

	const adminResponse = await admin(event, method, path)
	if (adminResponse) return adminResponse

	if (method === 'POST' && path === 'rooms') return newRoom()

	// Public and harmless: the host asks before believing a «closed» notice, which any pad could fake
	const status = /^rooms\/([^/]+)$/.exec(path)
	if (method === 'GET' && status) {
		const room = status[1].toUpperCase()
		if (!isRoomCode(room)) return json(400, { error: 'Código de sala no válido' })
		const [entry, blocked] = await Promise.all([getRoom(room), isBlocked(room)])
		return json(200, { status: roomVerdict(entry, blocked, Date.now() / 1000) })
	}

	const join = /^rooms\/([^/]+)\/join$/.exec(path)
	if (method === 'POST' && join) {
		const room = join[1].toUpperCase()
		const role = requestedRole(event.body)
		if (!isRoomCode(room)) return json(400, { error: 'Código de sala no válido' })
		if (!JOIN_ROLES.includes(role)) return json(400, { error: 'Papel no válido' })
		const [entry, blocked] = await Promise.all([getRoom(room), isBlocked(room)])
		if (roomVerdict(entry, blocked, Date.now() / 1000) === RoomStatus.Closed) return json(403, { error: 'Esta sala está cerrada.' })
		return json(200, issue(room, role))
	}

	return json(404, { error: 'No encontrado' })
}
