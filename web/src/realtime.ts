// Copied from moviola web/src/realtime.ts (topic prefix, client id and the local-rooms flag adapted)
// A room's realtime channel. The screen publishes the state and listens for commands;
// controllers listen to the state and publish commands. In production it is MQTT over WebSocket
// to IoT Core (the room token is the password); in demo mode, a BroadcastChannel between tabs.
import mqtt from 'mqtt'
import { LOCAL_ROOMS, type Session } from './api'

export type ChannelStatus = 'connecting' | 'online' | 'offline'

export interface Channel {
	publish(message: unknown): void
	close(): void
}

const ENDPOINT = import.meta.env.VITE_REALTIME_ENDPOINT as string | undefined
const AUTHORIZER = import.meta.env.VITE_REALTIME_AUTHORIZER as string | undefined
const TOPIC_PREFIX = (import.meta.env.VITE_TOPIC_PREFIX as string | undefined) ?? 'lagira/local'

function topicsFor(session: Session) {
	const state = `${TOPIC_PREFIX}/${session.room}/state`
	const command = `${TOPIC_PREFIX}/${session.room}/cmd`
	return session.role === 'host' ? { listen: command, speak: state } : { listen: state, speak: command }
}

export function openChannel(session: Session, onMessage: (message: any) => void, onStatus: (status: ChannelStatus) => void = () => {}): Channel {
	const { listen, speak } = topicsFor(session)
	return LOCAL_ROOMS ? openLocalChannel(listen, speak, onMessage, onStatus) : openMqttChannel(session, listen, speak, onMessage, onStatus)
}

function openLocalChannel(listen: string, speak: string, onMessage: (message: any) => void, onStatus: (status: ChannelStatus) => void): Channel {
	const input = new BroadcastChannel(listen)
	const output = new BroadcastChannel(speak)
	input.onmessage = (event) => onMessage(event.data)
	queueMicrotask(() => onStatus('online'))
	return { publish: (message) => output.postMessage(message), close: () => { input.close(); output.close() } }
}

function openMqttChannel(session: Session, listen: string, speak: string, onMessage: (message: any) => void, onStatus: (status: ChannelStatus) => void): Channel {
	onStatus('connecting')
	const url = `wss://${ENDPOINT}/mqtt?x-amz-customauthorizer-name=${encodeURIComponent(AUTHORIZER ?? '')}`
	const client = mqtt.connect(url, {
		protocolVersion: 5,
		username: '',
		password: session.token,
		clientId: `lagira-${session.role}-${Math.random().toString(36).slice(2, 12)}`,
		reconnectPeriod: 2000,
		// A late message is useless: the state is republished every few seconds
		clean: true,
	})
	client.on('connect', () => {
		client.subscribe(listen, { qos: 1 }, (error, granted) => {
			// A SUBACK with a code ≥ 128 is a refusal: without this we would be «connected» and receive nothing
			const refused = !!error || !!granted?.some((g) => g.qos >= 128)
			onStatus(refused ? 'offline' : 'online')
		})
	})
	client.on('message', (_topic, payload) => {
		try {
			onMessage(JSON.parse(new TextDecoder().decode(payload)))
		} catch {
			// anything that isn't JSON is ignored
		}
	})
	client.on('close', () => onStatus('offline'))
	client.on('error', () => onStatus('offline'))
	return {
		publish: (message) => { if (client.connected) client.publish(speak, JSON.stringify(message), { qos: 0 }) },
		close: () => client.end(true),
	}
}
