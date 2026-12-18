// Both pages: the Inbox panel (features/inbox/js/43-inbox.ts), laid out like the session switcher.
export default String.raw`.inbox-shade{position:fixed;inset:0;z-index:30;background:var(--palette-scrim)}
.inbox{position:fixed;z-index:31;left:12px;right:12px;top:calc(var(--safe-top) + 56px);max-width:560px;max-height:calc(100dvh - var(--safe-top) - 80px);margin:auto;background:var(--field);color:var(--text);border:1px solid var(--line);border-radius:20px;box-shadow:0 18px 50px color-mix(in srgb,var(--palette-shadow) 22%,transparent);overflow:hidden;display:flex;flex-direction:column}
.inbox[hidden],.inbox-shade[hidden]{display:none}
.inbox-title{margin:0;padding:14px 18px 10px;font-weight:600;font-size:var(--size);border-bottom:1px solid var(--line)}
.inbox-list{overflow:auto;padding:6px}
.inbox-h{margin:8px 12px 2px;color:var(--muted);font-size:var(--size-sm)}
.inbox-none{margin:10px 12px;color:var(--muted);font-size:var(--size)}
.inbox-row{display:flex;align-items:center;gap:10px;width:100%;min-height:52px;padding:8px 12px;border:0;border-radius:12px;background:none;color:var(--text);text-align:left;cursor:pointer}
.inbox-row:hover,.inbox-row:focus-visible{background:var(--pill);outline:0}
.inbox-main{flex:1;min-width:0}
.inbox-main b{display:block;font-weight:500;font-size:var(--size);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inbox-main small{display:block;color:var(--muted);font-size:var(--size-sm);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;
