// The rooms table: one entry per room while its tokens last, plus blocked codes, which never
// expire. The only data La Gira keeps on a server, and nothing in it is personal.
import { ConditionalCheckFailedException, DynamoDBClient, GetItemCommand, PutItemCommand, QueryCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
import { Resource } from 'sst'
import { type ListedRoom, ROOM_TTL_SECONDS, type RoomEntry, RoomStatus, closedUntil } from './rooms.js'

const db = new DynamoDBClient({})
const TABLE = () => Resource.Data.name
const ROOMS = 'room'
const BLOCKED = 'blocked'
const now = () => Math.floor(Date.now() / 1000)
/** Text read back from the table: anything that isn't «closed» counts as open */
const toStatus = (text: string | undefined) => (text === RoomStatus.Closed ? RoomStatus.Closed : RoomStatus.Open)

/** Records a new room; false when that code is already taken or blocked, so the caller draws another */
export async function createRoom(code: string): Promise<boolean> {
	if (await isBlocked(code)) return false
	try {
		await db.send(new PutItemCommand({
			TableName: TABLE(),
			Item: { pk: { S: ROOMS }, sk: { S: code }, status: { S: RoomStatus.Open }, createdAt: { N: String(now()) }, expires: { N: String(now() + ROOM_TTL_SECONDS) } },
			// An expired entry may linger until DynamoDB deletes it: it no longer counts as taken
			ConditionExpression: 'attribute_not_exists(sk) OR expires < :now',
			ExpressionAttributeValues: { ':now': { N: String(now()) } },
		}))
		return true
	} catch (error) {
		if (error instanceof ConditionalCheckFailedException) return false
		throw error
	}
}

export async function getRoom(code: string): Promise<RoomEntry | undefined> {
	const { Item } = await db.send(new GetItemCommand({ TableName: TABLE(), Key: { pk: { S: ROOMS }, sk: { S: code } } }))
	if (!Item) return undefined
	return { status: toStatus(Item.status?.S), expires: Number(Item.expires?.N ?? 0) }
}

export async function isBlocked(code: string): Promise<boolean> {
	const { Item } = await db.send(new GetItemCommand({ TableName: TABLE(), Key: { pk: { S: BLOCKED }, sk: { S: code } } }))
	return !!Item
}

/** Rooms whose tokens are still valid, newest first */
export async function listRooms(): Promise<ListedRoom[]> {
	const rooms: ListedRoom[] = []
	let start: Record<string, any> | undefined
	do {
		const page = await db.send(new QueryCommand({
			TableName: TABLE(),
			KeyConditionExpression: 'pk = :pk',
			FilterExpression: 'expires > :now',
			ExpressionAttributeValues: { ':pk': { S: ROOMS }, ':now': { N: String(now()) } },
			ExclusiveStartKey: start,
		}))
		for (const item of page.Items ?? []) {
			rooms.push({ code: item.sk.S!, status: toStatus(item.status?.S), createdAt: Number(item.createdAt?.N ?? 0), expires: Number(item.expires?.N ?? 0) })
		}
		start = page.LastEvaluatedKey
	} while (start)
	return rooms.sort((a, b) => b.createdAt - a.createdAt)
}

/** Marks a room closed for longer than any token issued before the close can last */
export async function closeRoom(code: string): Promise<void> {
	await db.send(new UpdateItemCommand({
		TableName: TABLE(),
		Key: { pk: { S: ROOMS }, sk: { S: code } },
		// `expires` is overwritten, not kept: a room closed late in its life would otherwise reopen while
		// tokens issued shortly before the close are still valid
		UpdateExpression: 'SET #status = :closed, expires = :expires, createdAt = if_not_exists(createdAt, :now)',
		ExpressionAttributeNames: { '#status': 'status' },
		ExpressionAttributeValues: { ':closed': { S: RoomStatus.Closed }, ':expires': { N: String(closedUntil(now())) }, ':now': { N: String(now()) } },
	}))
}

/** A blocked code is never handed out again and can't be entered; it has no expiry */
export async function blockCode(code: string): Promise<void> {
	await db.send(new PutItemCommand({ TableName: TABLE(), Item: { pk: { S: BLOCKED }, sk: { S: code }, blockedAt: { N: String(now()) } } }))
}
