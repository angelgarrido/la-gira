import { describe, expect, it } from 'vitest'
import { Difficulty, EntityKind, Topic } from '../model.js'
import {
	DEFAULT_TOPIC_WEIGHTS, type Scored, corroboration, exhaustedUntil, freshness, measuredDifficulty, needsMore, pickWeighted,
	score, shouldRetire, voteFactor,
} from '../rules.js'

const DAY = 86_400_000

describe('needsMore', () => {
	it.each([
		[EntityKind.Song, 4, true], [EntityKind.Song, 5, false],
		[EntityKind.Record, 9, true], [EntityKind.Record, 10, false],
		[EntityKind.Artist, 19, true], [EntityKind.Artist, 20, false],
	])('%s with %i active questions → %s', (kind, active, expected) => {
		expect(needsMore(kind, active)).toBe(expected)
	})
})

describe('exhaustedUntil', () => {
	it.each([[1, 30], [2, 90], [3, 180], [7, 180]])('after %i empty runs it waits %i days', (misses, days) => {
		expect(exhaustedUntil(1000, misses)).toBe(1000 + days * DAY)
	})
})

describe('shouldRetire', () => {
	const votes = { shown: 0, likes: 0, dislikes: 0, wrong: 0 }
	it.each([
		[{ ...votes, wrong: 1 }, false],
		[{ ...votes, wrong: 2 }, true],
		[{ ...votes, shown: 4, dislikes: 5 }, false], // too few showings to judge
		[{ ...votes, shown: 5, dislikes: 3 }, true],
		[{ ...votes, shown: 5, likes: 1, dislikes: 3 }, false],
		[{ ...votes, shown: 9, likes: 1, dislikes: 4 }, true],
	])('%o → %s', (counts, expected) => {
		expect(shouldRetire(counts)).toBe(expected)
	})
})

describe('measuredDifficulty', () => {
	it.each([
		[4, 0, Difficulty.Medium, Difficulty.Medium], // too few answers: the estimate stands
		[5, 4, Difficulty.Hard, Difficulty.Easy],
		[5, 3, Difficulty.Easy, Difficulty.Medium],
		[8, 1, Difficulty.Easy, Difficulty.Hard],
		[10, 6, Difficulty.Hard, Difficulty.Medium], // exactly 60 % is not over 60 %
		[20, 5, Difficulty.Easy, Difficulty.Medium], // exactly 25 % is not under 25 %
	])('%i asked, %i right, estimated %s → %s', (asked, correct, estimate, expected) => {
		expect(measuredDifficulty({ asked, correct, difficulty: estimate })).toBe(expected)
	})
})

describe('corroboration', () => {
	it.each([
		[['hola.com'], 1],
		[['hola.com', 'hola.com'], 1], // two pages of one site count once
		[['hola.com', 'bekia.es'], 1.25],
		[['hola.com', 'bekia.es', 'rtve.es'], 1.5],
		[['hola.com', 'bekia.es', 'rtve.es', 'efeeme.com'], 1.5],
		[[], 1],
	])('%o → %f', (sites, expected) => {
		expect(corroboration(sites)).toBe(expected)
	})
})

describe('freshness', () => {
	it.each([
		[false, 1990, 1],
		[false, undefined, 1],
		[true, 2026, 1],
		[true, 2025, 0.75],
		[true, 2024, 0.5],
		[true, 2023, 0.25],
		[true, 2022, 0], // older than three years: expired
		[true, undefined, 0.5],
	])('time-sensitive %s, about %s, in 2026 → %f', (timeSensitive, year, expected) => {
		expect(freshness({ timeSensitive, refersTo: year === undefined ? undefined : String(year) }, 2026)).toBe(expected)
	})
})

describe('voteFactor', () => {
	it('gives a question never shown a small bonus so new questions get played', () => {
		expect(voteFactor({ shown: 0, likes: 0, dislikes: 0 })).toBe(0.6)
	})
	it.each([
		[{ shown: 3, likes: 0, dislikes: 0 }, 0.5],
		[{ shown: 3, likes: 3, dislikes: 0 }, 0.8],
		[{ shown: 3, likes: 0, dislikes: 3 }, 0.2],
	])('%o → %f', (votes, expected) => {
		expect(voteFactor(votes)).toBe(expected)
	})
})

describe('score', () => {
	const base: Scored = { interest: 4, topic: Topic.Gossip, timeSensitive: false, sites: ['hola.com'], shown: 3, likes: 3, dislikes: 0 }

	it('multiplies interest, topic weight, freshness, corroboration and votes', () => {
		expect(score(base, DEFAULT_TOPIC_WEIGHTS, 2026)).toBeCloseTo(4 * 1.5 * 1 * 1 * 0.8)
		expect(score({ ...base, topic: Topic.Charts, sites: ['hola.com', 'rtve.es'] }, DEFAULT_TOPIC_WEIGHTS, 2026)).toBeCloseTo(4 * 1 * 1 * 1.25 * 0.8)
	})

	it('ranks gossip and stories above plain charts trivia by default', () => {
		expect(score(base, DEFAULT_TOPIC_WEIGHTS, 2026)).toBeGreaterThan(score({ ...base, topic: Topic.Charts }, DEFAULT_TOPIC_WEIGHTS, 2026))
		expect(DEFAULT_TOPIC_WEIGHTS[Topic.Story]).toBe(DEFAULT_TOPIC_WEIGHTS[Topic.Gossip])
	})

	it('is zero for expired gossip, so it is never played', () => {
		expect(score({ ...base, timeSensitive: true, refersTo: '2020' }, DEFAULT_TOPIC_WEIGHTS, 2026)).toBe(0)
	})
})

describe('pickWeighted', () => {
	it('picks by weight', () => {
		expect(pickWeighted([1, 1, 2], () => 0)).toBe(0)
		expect(pickWeighted([1, 1, 2], () => 0.49)).toBe(1)
		expect(pickWeighted([1, 1, 2], () => 0.5)).toBe(2)
		expect(pickWeighted([1, 1, 2], () => 0.999)).toBe(2)
	})

	it('never picks a zero weight', () => {
		for (const r of [0, 0.3, 0.6, 0.999]) expect(pickWeighted([0, 5, 0], () => r)).toBe(1)
	})

	it('returns -1 when nothing can be picked', () => {
		expect(pickWeighted([], () => 0.5)).toBe(-1)
		expect(pickWeighted([0, 0], () => 0.5)).toBe(-1)
	})
})
