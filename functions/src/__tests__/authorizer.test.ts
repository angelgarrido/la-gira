import { beforeEach, describe, expect, it, vi } from 'vitest'

// Made-up values: the real ones only exist in a deployed stage
vi.mock('sst', () => ({
	Resource: { SecretRoomTokenKey: { value: 'firma-de-prueba' }, App: { name: 'lagira', stage: 'dev' } },
}))
// The rooms table, in memory: which codes are closed or blocked
const closed = new Set<string>()
const blocked = new Set<string>()
vi.mock('../store.js', () => ({
	getRoom: async (code: string) => (closed.has(code) ? { status: 'closed', expires: Math.floor(Date.now() / 1000) + 3600 } : undefined),
	isBlocked: async (code: string) => blocked.has(code),
}))

import { handler } from '../authorizer'
import { signToken } from '../token'

const context = { invokedFunctionArn: 'arn:aws:lambda:eu-west-3:111122223333:function:authorizer' }
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600
const KEY = 'firma-de-prueba'

type Answer = { isAuthenticated: boolean; refreshAfterInSeconds?: number; policyDocuments: { Statement: { Action: string; Resource: string | string[] }[] }[] }

/** What IoT Core sends: the MQTT password arrives base64-encoded */
function connect(password?: string) {
	const mqtt = password === undefined ? {} : { password: Buffer.from(password).toString('base64'), username: 'phone' }
	return handler({ protocolData: { mqtt } } as never, context as never) as Promise<Answer>
}

describe('the realtime authorizer', () => {
	beforeEach(() => {
		closed.clear()
		blocked.clear()
	})

	it.each([
		['no password', undefined],
		['an empty password', ''],
		['a made-up token', 'not.a-token'],
		['a token signed with another key', signToken({ room: 'BCDFG', role: 'pad', exp: inAnHour() }, 'otra-firma')],
		['an expired token', signToken({ room: 'BCDFG', role: 'pad', exp: Math.floor(Date.now() / 1000) - 1 }, KEY)],
	])('refuses the connection with %s', async (_, password) => {
		const answer = await connect(password)
		expect(answer.isAuthenticated).toBe(false)
		expect(answer.policyDocuments).toEqual([])
	})

	it.each([['closed', closed], ['blocked', blocked]])('refuses a valid token for a %s room', async (_, set) => {
		set.add('BCDFG')
		const answer = await connect(signToken({ room: 'BCDFG', role: 'pad', exp: inAnHour() }, KEY))
		expect(answer.isAuthenticated).toBe(false)
		expect(answer.policyDocuments).toEqual([])
	})

	it('lets a valid pad token connect, read its room state and send commands, and asks again in five minutes', async () => {
		const answer = await connect(signToken({ room: 'BCDFG', role: 'pad', exp: inAnHour() }, KEY))
		expect(answer.isAuthenticated).toBe(true)
		expect(answer.refreshAfterInSeconds).toBe(300)
		const statements = answer.policyDocuments.flatMap((doc) => doc.Statement)
		expect(statements).toContainEqual(expect.objectContaining({ Action: 'iot:Publish', Resource: ['arn:aws:iot:eu-west-3:111122223333:topic/lagira/dev/BCDFG/cmd'] }))
		expect(statements).toContainEqual(expect.objectContaining({ Action: 'iot:Receive', Resource: ['arn:aws:iot:eu-west-3:111122223333:topic/lagira/dev/BCDFG/state'] }))
		// Never the screen's topic to publish on
		expect(statements.filter((s) => s.Action === 'iot:Publish').flatMap((s) => s.Resource)).not.toContain('arn:aws:iot:eu-west-3:111122223333:topic/lagira/dev/BCDFG/state')
	})
})
