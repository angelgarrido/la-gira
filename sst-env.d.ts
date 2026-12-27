/* Types of the linked resources. `sst dev` and `sst deploy` regenerate this file. */
import 'sst'
declare module 'sst' {
	export interface Resource {
		App: { name: string; stage: string }
		Data: { name: string; type: 'sst.aws.Dynamo' }
		Realtime: { authorizer: string; endpoint: string; type: 'sst.aws.Realtime' }
		SecretAdminKey: { type: 'sst.sst.Secret'; value: string }
		SecretRoomTokenKey: { type: 'sst.sst.Secret'; value: string }
	}
}
export {}
