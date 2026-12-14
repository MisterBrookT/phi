// Pi repaints on every ui.setStatus, even when the text is the same (interactive-mode setExtensionStatus calls
// requestRender unconditionally). Timers that re-set an unchanged status (remote "awake" every 5 s, chat waits every
// 30 s, health every 60 s) wrote to an idle terminal for nothing (brook 11-10, tests/core/flow-tui-jitter.test.mjs).
// One per plugin; call forget() at session_start, because Pi clears every extension status on reload and session switch.
type StatusUi = { setStatus?: (key: string, text?: string) => void };

export function statusOnce() {
	const last = new Map<string, string | undefined>();
	return {
		set(ui: StatusUi | undefined, key: string, text: string | undefined): void {
			if (!ui) return;
			if (last.has(key) && last.get(key) === text) return;
			last.set(key, text);
			ui.setStatus?.(key, text);
		},
		forget(): void { last.clear(); },
	};
}
