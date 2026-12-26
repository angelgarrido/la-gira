/* Types of the linked resources. `sst dev` and `sst deploy` regenerate this file. */
import 'sst'
declare module 'sst' {
	export interface Resource {
		App: { name: string; stage: string }
		SecretRoomTokenKey: { type: 'sst.sst.Secret'; value: string }
	}
}
export {}
