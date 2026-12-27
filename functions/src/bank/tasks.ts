// The LLM task registry: every model call the pipeline makes is one of these tasks, and its
// model, budget, prompt and output schema live here and nowhere else (the pattern of the owner's
// other project's ai-router). Changing a model is one line and a deploy.
// Schemas are for structured outputs (`output_config.format`): every object closed and every
// property required, and no numeric or length limits (unsupported), which outputs.ts checks instead.
import { Difficulty, QuestionKind, Topic } from './model.js'
import { CheckProblem } from './outputs.js'
import { GapKind } from './passage.js'

export enum BankTask {
	Extract = 'extract',
	Write = 'write',
	Check = 'check',
	Passage = 'passage',
}

/** `output_config.effort`; on Opus 5.5 thinking is always on and this sets its depth */
export enum Effort { Low = 'low', Medium = 'medium', High = 'high' }

export interface TaskProfile {
	model: string
	maxOutputTokens: number
	effort: Effort
	timeoutMs: number
	/** File in functions/prompts/; a new version is a new file, never an edit */
	prompt: string
	schema: Record<string, unknown>
}

const OPUS = 'claude-opus-5-5'

const values = (e: Record<string, string>) => Object.values(e)
const text = { type: 'string' }
const textOrNull = { anyOf: [{ type: 'string' }, { type: 'null' }] }
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })

const EXTRACT_SCHEMA = object({
	facts: {
		type: 'array',
		items: object({
			about: text,
			statement: text,
			topic: { type: 'string', enum: values(Topic) },
			interest: { type: 'integer' },
			refersTo: textOrNull,
			timeSensitive: { type: 'boolean' },
			repeatsFact: textOrNull,
			citesSite: textOrNull,
		}),
	},
})

const WRITE_SCHEMA = object({
	questions: {
		type: 'array',
		items: object({
			fact: text,
			kind: { type: 'string', enum: values(QuestionKind) },
			text,
			answer: text,
			options: { type: 'array', items: text },
			difficulty: { type: 'string', enum: values(Difficulty) },
		}),
	},
})

const CHECK_SCHEMA = object({
	verdicts: {
		type: 'array',
		items: object({
			question: { type: 'integer' },
			ok: { type: 'boolean' },
			problem: { anyOf: [{ type: 'string', enum: values(CheckProblem).filter((problem) => problem !== CheckProblem.NoVerdict) }, { type: 'null' }] },
		}),
	},
})

const PASSAGE_SCHEMA = object({
	candidate: { type: 'integer' },
	gap: object({
		kind: { type: 'string', enum: values(GapKind) },
		line: { type: 'integer' },
		/** Two positions for a words gap; empty for a line gap */
		words: { type: 'array', items: { type: 'integer' } },
	}),
})

export const TASKS: Record<BankTask, TaskProfile> = {
	[BankTask.Extract]: { model: OPUS, maxOutputTokens: 4000, effort: Effort.Medium, timeoutMs: 120_000, prompt: 'extract.v1.md', schema: EXTRACT_SCHEMA },
	[BankTask.Write]: { model: OPUS, maxOutputTokens: 6000, effort: Effort.Medium, timeoutMs: 120_000, prompt: 'write.v1.md', schema: WRITE_SCHEMA },
	[BankTask.Check]: { model: OPUS, maxOutputTokens: 2000, effort: Effort.High, timeoutMs: 120_000, prompt: 'check.v1.md', schema: CHECK_SCHEMA },
	[BankTask.Passage]: { model: OPUS, maxOutputTokens: 1000, effort: Effort.Low, timeoutMs: 60_000, prompt: 'passage.v1.md', schema: PASSAGE_SCHEMA },
}
