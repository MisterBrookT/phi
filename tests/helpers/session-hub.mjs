// A hub for tests that run a real session: the phi-hub service's role (sessions never host it). Same token as tokenPath.
import { readRemoteToken, startRemoteHub } from "../../plugins/remote/hub/remote-hub.ts";

export async function sessionHub(t, tokenPath, options = {}) {
	const hub = await startRemoteHub({ token: await readRemoteToken(tokenPath), port: 0, ...options });
	t.after(() => hub.close());
	return hub;
}
