import { configDefaults, defineConfig } from 'vitest/config'

/**
 * One coverage floor for statements, branches, functions and lines alike: per-metric or
 * per-file thresholds churn on every refactor. Raise it as tests are added; never lower it
 * to make a change pass.
 */
const COVERAGE_FLOOR = 75

export default defineConfig({
	test: {
		// The reviewer agents check out copies of the repo under .claude/worktrees: don't run their tests too
		exclude: [...configDefaults.exclude, '.claude/**'],
		coverage: {
			provider: 'v8',
			// Pure logic that runs without a browser or AWS. The DOM/network glue (ui.ts, main.ts,
			// realtime.ts, api.ts, music.ts) and the Lambda handlers are checked by hand in `npm run demo`.
			include: ['web/src/engine.ts', 'web/src/board.ts', 'web/src/quiz.ts', 'web/src/route.ts', 'web/src/names.ts', 'web/src/minis.ts', 'web/src/pads.ts', 'web/src/tv3d/quality.ts', 'functions/src/token.ts', 'functions/src/topics.ts', 'functions/src/rooms.ts', 'functions/src/bank/keys.ts', 'functions/src/bank/rules.ts', 'functions/src/bank/import.ts', 'functions/src/bank/passage.ts', 'functions/src/bank/question-shape.ts', 'functions/src/bank/queries.ts', 'functions/src/bank/budget.ts', 'functions/src/bank/tasks.ts', 'functions/src/bank/outputs.ts', 'functions/src/bank/apply-import.ts', 'functions/src/bank/sites.ts'],
			reporter: ['text', 'lcov'],
			thresholds: {
				statements: COVERAGE_FLOOR,
				branches: COVERAGE_FLOOR,
				functions: COVERAGE_FLOOR,
				lines: COVERAGE_FLOOR,
			},
		},
	},
})
