/// <reference path="./.sst/platform/config.d.ts" />

// La Gira: static web + a minimal API (rooms) + a realtime channel + one table (rooms for the admin). Music and lyrics are
// fetched by the browser straight from Deezer and LRCLIB, so no key lives here.
// Everything sits in eu-west-3 so it can be removed in one go. Unavoidable exceptions:
// CloudFront and its certificate (us-east-1) and the DNS record in Route 53 (global).
export default $config({
	app(input) {
		return {
			name: 'lagira',
			removal: 'remove',
			home: 'aws',
			providers: {
				aws: {
					// In CI the credentials come from environment variables
					profile: process.env.CI ? undefined : 'moviola-temp',
					region: 'eu-west-3',
					defaultTags: {
						tags: { project: 'la-gira', owner: 'angelgarrido', managed_by: 'sst', environment: input?.stage ?? 'dev' },
					},
				},
			},
		}
	},
	async run() {
		const domain = $app.stage === 'prod' ? 'lagira.agp.cat' : `${$app.stage}.lagira.agp.cat`
		// `{app}/{stage}` keeps each deployment's topics apart on the account's shared IoT endpoint
		const topicPrefix = `${$app.name}/${$app.stage}`

		// Loaded from `.secrets` with `npm run secrets:load` (see `secrets.template`)
		const tokenSecret = new sst.Secret('SecretRoomTokenKey')
		// The admin types it into /?admin to list, close and block rooms
		const adminSecret = new sst.Secret('SecretAdminKey')

		// The one table: an entry per room while its tokens last (DynamoDB deletes it at `expires`) and
		// blocked codes. Nothing personal; the game itself stays on the host screen
		const data = new sst.aws.Dynamo('Data', {
			fields: { pk: 'string', sk: 'string' },
			primaryIndex: { hashKey: 'pk', rangeKey: 'sk' },
			ttl: 'expires',
		})

		const realtime = new sst.aws.Realtime('Realtime', {
			authorizer: { handler: 'functions/src/authorizer.handler', link: [tokenSecret, data] },
		})

		const api = new sst.aws.Function('Api', {
			handler: 'functions/src/api.handler',
			// The realtime link lets the API publish the «sala cerrada» notice
			link: [tokenSecret, adminSecret, data, realtime],
			timeout: '10 seconds',
			url: { cors: { allowOrigins: [`https://${domain}`, 'http://localhost:5173'] } },
		})

		// Only the sources the page uses, as in Moviola. The screen keeps the saved game and the admin
		// key in browser storage, so a script that got in some other way must not run or send them out.
		// Deezer needs `script-src` (its API is JSONP); covers and previews come from Deezer's and
		// Apple's CDNs; inline styles stay because the UI sets colours through `style` attributes.
		// Report-only for now: a missing source shows as a console warning on dev instead of a broken
		// game. Switch the header to `content-security-policy` once dev runs clean.
		const contentSecurityPolicy = $interpolate`default-src 'self'; script-src 'self' https://api.deezer.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https://*.dzcdn.net https://*.mzstatic.com; media-src 'self' https://*.dzcdn.net https://audio-ssl.itunes.apple.com https://*.mzstatic.com; connect-src 'self' ${api.url} wss://${realtime.endpoint} https://itunes.apple.com https://lrclib.net; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`

		const web = new sst.aws.StaticSite('Web', {
			path: 'web',
			edge: {
				viewerResponse: {
					// frame-ancestors does nothing in a report-only header, so framing is refused separately until the policy is enforced
					injection: contentSecurityPolicy.apply((csp) => `event.response.headers['content-security-policy-report-only'] = { value: ${JSON.stringify(csp)} }; event.response.headers['x-frame-options'] = { value: 'DENY' };`),
				},
			},
			build: { command: 'npm run build', output: 'dist' },
			dev: { command: 'npm run dev' },
			domain,
			environment: {
				VITE_API_URL: api.url,
				VITE_REALTIME_ENDPOINT: realtime.endpoint,
				VITE_REALTIME_AUTHORIZER: realtime.authorizer,
				VITE_TOPIC_PREFIX: topicPrefix,
			},
		})

		return { web: web.url, api: api.url, realtimeEndpoint: realtime.endpoint }
	},
})
