// The shape every question must have, whoever wrote it: an import file, the pipeline's LLM or
// the admin. One set of rules, so a question that passes one door passes them all.
import { normaliseText } from './keys.js'
import { QuestionKind } from './model.js'

export const MAX_TEXT = 200
export const MAX_ANSWER = 80
export const MAX_OPTION = 80
// Whole numbers, or a dot for decimals; no thousands separators, so "1,000" can't be read two ways
const NUMBER = /^-?\d+(\.\d+)?$/

export interface QuestionShape {
	/** Unknown when the kind itself was invalid: the checks that don't depend on it still run */
	kind?: QuestionKind
	text: string
	answer: string
	options: string[]
}

/** Everything wrong with a question's text, answer and options; empty when it is fine */
export function questionProblems({ kind, text, answer, options }: QuestionShape): string[] {
	const problems: string[] = []
	const fail = (message: string) => problems.push(message)
	if (text.length > MAX_TEXT) fail(`"text" is longer than ${MAX_TEXT} characters`)
	if (answer.length > MAX_ANSWER) fail(`"answer" is longer than ${MAX_ANSWER} characters`)
	if (options.some((option) => option.length > MAX_OPTION)) fail(`an option is longer than ${MAX_OPTION} characters`)
	if (options.some((option) => !option)) fail('an option is empty')
	if (options.some((option) => normaliseText(option) === normaliseText(answer))) fail('an option repeats the answer')
	if (new Set(options.map(normaliseText)).size < options.length) fail('two options are the same')
	switch (kind) {
		case QuestionKind.Choice:
			if (options.length !== 3) fail('a choice question needs exactly 3 wrong options')
			break
		case QuestionKind.Open:
			// Three wrong options let the same question be shown as a choice
			if (options.length !== 0 && options.length !== 3) fail('an open question takes no options or exactly 3 wrong ones')
			break
		case QuestionKind.Truths:
			if (options.length !== 2) fail('a truths question needs exactly 2 true statements in "options" (the answer is the lie)')
			break
		case QuestionKind.Number:
			if (!NUMBER.test(answer)) fail('a number question needs a number as its answer')
			if (options.length) fail('a number question takes no options')
			break
		case QuestionKind.TrueFalse:
			if (answer !== 'true' && answer !== 'false') fail('a true-false question needs "true" or "false" as its answer')
			if (options.length) fail('a true-false question takes no options')
			break
	}
	return problems
}
