// Checks what the LLM answered before anything is stored. Structured outputs guarantee the JSON
// shape; everything else (ids it was given, ranges, lengths, the rules per question kind) is
// checked here. A bad item is dropped with its reason; a bad shape throws, and the run retries.
import { siteOf } from './keys.js'
import { Difficulty, QuestionKind, Topic } from './model.js'
import { questionProblems } from './question-shape.js'

const MAX_STATEMENT = 300

export interface Dropped {
	index: number
	reason: string
}

export interface ExtractedFact {
	about: string
	statement: string
	topic: Topic
	interest: number
	refersTo?: string
	timeSensitive: boolean
	/** Id of a fact we already hold that this page also states: it adds a source, not a fact */
	repeatsFact?: string
	/** Site the page says the story came from, so it counts for that site, not as a new one */
	citesSite?: string
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const has = <T extends string>(values: Record<string, T>, value: unknown): value is T => Object.values(values).includes(value as T)
const optional = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

function list(output: unknown, field: string, task: string): unknown[] {
	if (!isObject(output) || !Array.isArray(output[field])) throw new Error(`${task} output is not { ${field}: [...] }`)
	return output[field] as unknown[]
}

export function parseExtract(output: unknown, context: { entities: string[]; facts: string[] }): { facts: ExtractedFact[]; dropped: Dropped[] } {
	const facts: ExtractedFact[] = []
	const dropped: Dropped[] = []
	list(output, 'facts', 'extract').forEach((item, index) => {
		const drop = (reason: string) => dropped.push({ index, reason })
		if (!isObject(item)) return drop('not an object')
		if (typeof item.about !== 'string' || !context.entities.includes(item.about)) return drop('unknown entity')
		const statement = typeof item.statement === 'string' ? item.statement.trim() : ''
		if (!statement) return drop('empty statement')
		if (statement.length > MAX_STATEMENT) return drop('statement too long')
		if (!has(Topic, item.topic)) return drop('unknown topic')
		if (!Number.isInteger(item.interest) || (item.interest as number) < 1 || (item.interest as number) > 5) return drop('interest must be 1 to 5')
		const fact: ExtractedFact = { about: item.about, statement, topic: item.topic, interest: item.interest as number, timeSensitive: item.timeSensitive === true }
		const refersTo = optional(item.refersTo)
		if (refersTo) fact.refersTo = refersTo
		// An id we never gave can't be a repeat: keep the fact as a new one
		if (typeof item.repeatsFact === 'string' && context.facts.includes(item.repeatsFact)) fact.repeatsFact = item.repeatsFact
		const cited = optional(item.citesSite) && siteName(optional(item.citesSite) as string)
		if (cited) fact.citesSite = cited
		facts.push(fact)
	})
	return { facts, dropped }
}

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

/** "www.Hola.com" or "https://hola.com/x" → "hola.com"; a bare name ("Billboard") can't match any page's site, so it is dropped */
function siteName(text: string): string | undefined {
	try {
		const site = siteOf(text.includes('://') ? text : `https://${text}`)
		return DOMAIN.test(site) ? site : undefined
	} catch {
		return undefined
	}
}

export interface WrittenQuestion {
	fact: string
	kind: QuestionKind
	text: string
	answer: string
	options: string[]
	difficulty: Difficulty
}

export function parseWrite(output: unknown, context: { facts: string[] }): { questions: WrittenQuestion[]; dropped: Dropped[] } {
	const questions: WrittenQuestion[] = []
	const dropped: Dropped[] = []
	const used = new Set<string>()
	list(output, 'questions', 'write').forEach((item, index) => {
		const drop = (reason: string) => dropped.push({ index, reason })
		if (!isObject(item)) return drop('not an object')
		if (typeof item.fact !== 'string' || !context.facts.includes(item.fact)) return drop('unknown fact')
		if (!has(QuestionKind, item.kind)) return drop('unknown kind')
		if (!has(Difficulty, item.difficulty)) return drop('unknown difficulty')
		const text = typeof item.text === 'string' ? item.text.trim() : ''
		const answer = typeof item.answer === 'string' ? item.answer.trim() : ''
		if (!text) return drop('empty text')
		if (!answer) return drop('empty answer')
		const options = Array.isArray(item.options) ? item.options.filter((option): option is string => typeof option === 'string').map((option) => option.trim()) : []
		const problems = questionProblems({ kind: item.kind, text, answer, options })
		if (problems.length) return drop(problems.join('; '))
		// The design: a fact gives at most one question per kind
		const key = `${item.fact}|${item.kind}`
		if (used.has(key)) return drop(`a second ${item.kind} question from the same fact`)
		used.add(key)
		questions.push({ fact: item.fact, kind: item.kind, text, answer, options, difficulty: item.difficulty })
	})
	return { questions, dropped }
}

export enum CheckProblem {
	/** The question doesn't follow from its fact */
	NotSupported = 'not-supported',
	/** More than one answer could be right */
	AnswerNotUnique = 'answer-not-unique',
	/** It is about a different entity than its link */
	WrongEntity = 'wrong-entity',
	/** The question gives its answer away */
	GivesAway = 'gives-away',
	Other = 'other',
	/** The check said nothing clear about it */
	NoVerdict = 'no-verdict',
}

export type Verdict = { ok: true } | { ok: false; problem: CheckProblem }

/** One verdict per question, in order. Fails closed: anything but a clear ok, with no problem, is a failure. */
export function parseCheck(output: unknown, questionCount: number): Verdict[] {
	const verdicts: Verdict[] = Array.from({ length: questionCount }, () => ({ ok: false, problem: CheckProblem.NoVerdict }))
	// A failure sticks: a second verdict for the same question can fail it, never pass it again
	const failed = new Set<number>()
	for (const item of list(output, 'verdicts', 'check')) {
		if (!isObject(item) || !Number.isInteger(item.question) || (item.question as number) < 0 || (item.question as number) >= questionCount) continue
		const index = item.question as number
		if (item.ok === true && item.problem == null) {
			if (!failed.has(index)) verdicts[index] = { ok: true }
		}
		else if (item.ok === true || item.ok === false) {
			const problem = has(CheckProblem, item.problem) && item.problem !== CheckProblem.NoVerdict ? item.problem : CheckProblem.Other
			verdicts[index] = { ok: false, problem }
			failed.add(index)
		}
	}
	return verdicts
}
