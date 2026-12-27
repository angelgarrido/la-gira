// What the screen accepts from a phone over the channel. The channel is open to anyone with a pad
// token for the room, so the message is untrusted: only a real player index may send a command.
// The screen's own id (SCREEN) is for the screen's buttons, never for a phone, or a phone could
// judge its own answer or move the game on.
import type { GiraCommand } from './types'

/** The player and command to hand to the engine, or null when the message isn't a valid command */
export function padCommand(message: unknown): { player: number; cmd: GiraCommand } | null {
	if (!message || typeof message !== 'object') return null
	const { t, player, cmd } = message as { t?: unknown; player?: unknown; cmd?: unknown }
	if (t !== 'cmd') return null
	if (!Number.isInteger(player) || (player as number) < 0) return null
	if (!cmd || typeof cmd !== 'object' || typeof (cmd as { a?: unknown }).a !== 'string') return null
	return { player: player as number, cmd: cmd as GiraCommand }
}
