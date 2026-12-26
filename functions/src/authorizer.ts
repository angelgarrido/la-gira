// Copied from moviola functions/src/authorizer.ts
// IoT Core authorizer: the browser connects with its room token as the MQTT password.
import { Resource } from 'sst'
import { realtime } from 'sst/aws/realtime'
import { verifyToken } from './token.js'
import { grantsFor } from './topics.js'

export const handler = realtime.authorizer(async (token) => {
	const claims = verifyToken(token, Resource.SecretRoomTokenKey.value)
	if (!claims) return { subscribe: [], publish: [] }
	return grantsFor(claims.role, `${Resource.App.name}/${Resource.App.stage}`, claims.room)
})
