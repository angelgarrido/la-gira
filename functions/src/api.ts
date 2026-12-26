// Minimal API behind a Function URL: create a room and join one. There is no database: the
// backend only signs room tokens, and whoever holds a valid token for a room may enter it
// with that role.
import { randomInt } from 'node:crypto'
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda'
import { Resource } from 'sst'
import { type Role, isRoomCode, newRoomCode, signToken } from './token.js'

const TOKEN_TTL_SECONDS = 12 * 60 * 60
const JOIN_ROLES: Role[] = ['pad', 'viewer']

const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
	statusCode,
	headers: { 'content-type': 'application/json' },
	body: JSON.stringify(body),
})

function issue(room: string, role: Role) {
	const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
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

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
	const method = event.requestContext.http.method
	const path = event.rawPath.replace(/^\/+|\/+$/g, '')

	if (method === 'POST' && path === 'rooms') return json(200, issue(newRoomCode(randomInt), 'host'))

	const join = /^rooms\/([^/]+)\/join$/.exec(path)
	if (method === 'POST' && join) {
		const room = join[1].toUpperCase()
		const role = requestedRole(event.body)
		if (!isRoomCode(room)) return json(400, { error: 'Código de sala no válido' })
		if (!JOIN_ROLES.includes(role)) return json(400, { error: 'Papel no válido' })
		return json(200, issue(room, role))
	}

	return json(404, { error: 'No encontrado' })
}
