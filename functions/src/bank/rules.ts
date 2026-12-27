// The bank's rules as plain functions: when an entity has enough questions, when to stop
// searching, when a question retires, how hard it is and how high it ranks.
// See docs/design/question-bank.md → "When it runs", "Ranking", "Votes" and "Difficulty".
import { Difficulty, EntityKind, Topic } from './model.js'

const DAY_MS = 86_400_000

/** Active questions an entity needs before it stops being queued */
export const TARGETS: Record<EntityKind, number> = {
	[EntityKind.Song]: 5,
	[EntityKind.Record]: 10,
	[EntityKind.Artist]: 20,
}

export const needsMore = (kind: EntityKind, activeQuestions: number) => activeQuestions < TARGETS[kind]

/** Days to wait after the first, second and third (and later) run that found nothing new */
const EXHAUSTED_DAYS = [30, 90, 180]

export function exhaustedUntil(now: number, misses: number): number {
	const days = EXHAUSTED_DAYS[Math.min(Math.max(misses, 1), EXHAUSTED_DAYS.length) - 1]
	return now + days * DAY_MS
}

interface Votes {
	shown: number
	likes: number
	dislikes: number
	wrong: number
}

/** Votes need a few showings before they say anything; «Incorrecta» twice is enough on its own */
const MIN_SHOWN_TO_RETIRE = 5

export function shouldRetire({ shown, likes, dislikes, wrong }: Votes): boolean {
	return wrong >= 2 || (shown >= MIN_SHOWN_TO_RETIRE && dislikes - likes >= 3)
}

const MIN_ASKED_TO_MEASURE = 5

/** The estimate stands until the question has been asked enough times to measure it */
export function measuredDifficulty({ asked, correct, difficulty }: { asked: number; correct: number; difficulty: Difficulty }): Difficulty {
	if (asked < MIN_ASKED_TO_MEASURE) return difficulty
	const rate = correct / asked
	if (rate > 0.6) return Difficulty.Easy
	if (rate < 0.25) return Difficulty.Hard
	return Difficulty.Medium
}

/** Gossip and stories first: what the owner wants more of right now */
export const DEFAULT_TOPIC_WEIGHTS: Record<Topic, number> = {
	[Topic.Gossip]: 1.5,
	[Topic.Story]: 1.5,
	[Topic.Career]: 1,
	[Topic.Record]: 1,
	[Topic.Charts]: 1,
	[Topic.Live]: 1,
	[Topic.Trivia]: 1,
}

/** Counted by distinct site, so two pages of one site count once */
export function corroboration(sites: string[]): number {
	const distinct = new Set(sites).size
	if (distinct >= 3) return 1.5
	if (distinct === 2) return 1.25
	return 1
}

/** Years a time-sensitive fact stays playable */
const GOSSIP_MAX_AGE = 3

export function freshness({ timeSensitive, refersTo }: { timeSensitive: boolean; refersTo?: string }, currentYear: number): number {
	if (!timeSensitive) return 1
	const year = refersTo ? Number.parseInt(refersTo, 10) : Number.NaN
	if (Number.isNaN(year)) return 0.5 // a choice: no year, so half way between new and expired
	const age = Math.max(0, currentYear - year)
	return age > GOSSIP_MAX_AGE ? 0 : 1 - age / (GOSSIP_MAX_AGE + 1)
}

/** A question never shown gets a little over the neutral 0.5, so new questions get played */
const NEW_QUESTION_VOTES = 0.6

export function voteFactor({ shown, likes, dislikes }: { shown: number; likes: number; dislikes: number }): number {
	if (shown === 0) return NEW_QUESTION_VOTES
	return (likes + 1) / (likes + dislikes + 2)
}

export interface Scored {
	interest: number
	topic: Topic
	timeSensitive: boolean
	refersTo?: string
	sites: string[]
	shown: number
	likes: number
	dislikes: number
}

export function score(question: Scored, weights: Record<Topic, number>, currentYear: number): number {
	return question.interest * weights[question.topic] * freshness(question, currentYear) * corroboration(question.sites) * voteFactor(question)
}

/** Index drawn at random in proportion to the weights; -1 when every weight is zero */
export function pickWeighted(weights: number[], random: () => number): number {
	const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0)
	if (total <= 0) return -1
	let target = random() * total
	for (let i = 0; i < weights.length; i++) {
		if (weights[i] <= 0) continue
		if (target < weights[i]) return i
		target -= weights[i]
	}
	// Only reached through rounding at the very top: the last index that can be picked
	for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return i
	return -1
}
