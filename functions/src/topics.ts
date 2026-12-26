// Copied from moviola functions/src/topics.ts
// A room's MQTT topics and what each role may do. Only the screen publishes the state;
// controllers only send commands; viewers only listen.
import type { Role } from './token.js'

export const stateTopic = (prefix: string, room: string) => `${prefix}/${room}/state`
export const commandTopic = (prefix: string, room: string) => `${prefix}/${room}/cmd`

export function grantsFor(role: Role, prefix: string, room: string): { subscribe: string[]; publish: string[] } {
	const state = stateTopic(prefix, room)
	const command = commandTopic(prefix, room)
	if (role === 'host') return { subscribe: [command], publish: [state] }
	if (role === 'pad') return { subscribe: [state], publish: [command] }
	return { subscribe: [state], publish: [] }
}
