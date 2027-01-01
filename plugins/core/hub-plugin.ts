// How a feature plugs into the phone hub (plugins/remote): its own API routes, phone events,
// extra fields on sessions, and which routes the relay may forward. The hub itself names no feature.

/** A live session as plugins see it; the optional fields are what its snapshot says (parent, role = PHI_AGENT, run = PHI_RUN). */
export interface HubLiveSession { /** Its process ended to save memory; set only on the board's own rows. */ asleep?: true; id: string; name: string; cwd: string; busy: boolean; pid?: number; parent?: string; waiting?: number; asks?: string; role?: string; run?: string; todos?: { text: string; status: string }[]; named?: boolean; helpers?: { session?: string; task: string }[] }
export interface HubPush { title: string; body: string; session: string; tag: string; view?: string }

export interface HubStoppedSession { id: string; name: string; cwd: string; parent?: string; role?: string; stopped: number; starting?: boolean; error?: string; /** It sleeps, and wakes when a message is queued for it. */ asleep?: true }

/** What the hub lends a plugin. */
export interface HubContext {
	/** Send an event to every connected phone. */
	publish(event: string, data: unknown): void;
	/** Push a notification (skipped when push is off). */
	notify(message: HubPush): void;
	liveSessions(): HubLiveSession[];
	/** Sessions that ended without being closed on purpose (remote/hub/stopped.ts). Never live. */
	stoppedSessions?(): HubStoppedSession[];
	/** Queue a prompt into a live session (follow-up if busy). False if that session is not connected. */
	queue(session: string, text: string): boolean;
	/** A quiet line the session sees on its next turn; it never starts a turn. */
	note?(session: string, text: string): boolean;
	/** Let pages reach this 127.0.0.1 port of the Mac through the pin proxy: an action just opened it. */
	openPort?(port: number): void;
	/** Re-send one session and the session list to phones (after the plugin's session fields changed). */
	refreshSession(session: string): void;
}

export interface HubRouteResult { status: number; body: unknown }

/** One feature's hub side. Every hook is optional. */
export interface HubPluginInstance {
	/** Answer an /api request, or return undefined to let the hub continue. */
	route?(method: string, path: string, body: () => Promise<any>): Promise<HubRouteResult | undefined> | HubRouteResult | undefined;
	/** Events every phone gets when it connects: [event, data]. */
	initial?(): [string, unknown][];
	/** Extra fields on a session-list row / full session. */
	summary?(session: string): Record<string, unknown> | undefined;
	/** `snapshot` is the session as the Mac sent it (read-only), so a plugin can fill a missing screen part. */
	session?(session: string, snapshot?: any): Record<string, unknown> | undefined;
	sessionJoined?(session: string): void;
	/** A sleeping session was closed or deleted. It has no process that could say so itself. */
	sessionClosed?(session: string): void;
	close?(): void;
}
export type HubPlugin = (ctx: HubContext) => HubPluginInstance;

/** One phone-page piece a plugin adds (its `web.ts` exports `web`): `text` goes right after the place `after`
 * (a name in `places` of plugins/remote/web/page-contract.json), so cascade order and script globals stay as the page expects.
 * `feature` is the features.json switch that turns it off. */
export interface WebPiece { feature: string; file: string; after: string; text: string }
export interface WebPieces { css: WebPiece[]; js: WebPiece[] }

/** A background job the always-running hub service starts once (a plugin's hub.ts exports it as `job`); returns its stop. */
export type HubJob = (log: (line: string) => void) => () => void;

/** Relay allow-list entries a plugin adds: phone requests the relay may forward to the Mac. */
export type RelayRule = (path: string, method: string) => boolean;

// Plugins register here when Pi loads them; the hub reads the registry when it starts. On globalThis
// because Pi may load each extension as its own module graph.
interface Registry { hub: Map<string, HubPlugin>; relay: Map<string, RelayRule> }
const registry = (): Registry => ((globalThis as any).__phiHubPlugins ??= { hub: new Map(), relay: new Map() });

/** Add a feature to the hub: its routes and events, and the phone requests the relay may forward. */
export function registerHubPlugin(name: string, plugin: HubPlugin, relay?: RelayRule): void {
	registry().hub.set(name, plugin);
	if (relay) registry().relay.set(name, relay);
}
export const registeredHubPlugins = (): HubPlugin[] => [...registry().hub.values()];
export const pluginRelayAllowed = (path: string, method: string) => [...registry().relay.values()].some(rule => rule(path, method));
