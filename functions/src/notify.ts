// Tells everyone in a room that the admin closed it, straight away: the authorizer only drops
// open connections at its next policy refresh, which can be minutes later.
import { IoTDataPlaneClient, PublishCommand } from '@aws-sdk/client-iot-data-plane'
import { Resource } from 'sst'
import { commandTopic, stateTopic } from './topics.js'

/** Same shape as `RoomClosed` in web/src/types.ts: web and functions share no code, keep both in sync */
const CLOSED = JSON.stringify({ t: 'closed' })

let client: IoTDataPlaneClient | undefined

export async function announceClosed(room: string): Promise<void> {
	client ??= new IoTDataPlaneClient({ endpoint: `https://${Resource.Realtime.endpoint}` })
	const prefix = `${Resource.App.name}/${Resource.App.stage}`
	// The host listens on `cmd` and the pads and viewers on `state`
	for (const topic of [commandTopic(prefix, room), stateTopic(prefix, room)]) {
		await client.send(new PublishCommand({ topic, qos: 1, payload: new TextEncoder().encode(CLOSED) }))
	}
}
