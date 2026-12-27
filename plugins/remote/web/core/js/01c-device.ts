// Phone page script, verbatim, in page order.
// brook 2026-12-27 ("for ipad, think on a global mechanism"): one table says for each action that touches the Mac what each
// device does. Every button, palette entry and command asks deviceWay(action); no feature checks the device itself. An
// action with no way on a device ('') is not shown there.
export default String.raw`const DEVICE_WAYS={
/*        the Mac itself      iPad or another browser    iPhone */
code:   {mac:'app',          pad:'page',                phone:''},
finder: {mac:'finder',       pad:'files',               phone:'files'}};
/* The page at 127.0.0.1 is on the Mac itself; through the relay or the tailnet it is not. */
const deviceKind=()=>!paired&&/^(localhost|127\.0\.0\.1)$/.test(location.hostname)?'mac':Math.min(innerWidth,innerHeight)<600?'phone':'pad';
const deviceWay=action=>DEVICE_WAYS[action][deviceKind()];
const macReveal=how=>pageApi('postReveal',[],'',{body:JSON.stringify({session:current.id,how,path:current.cwd})}).catch(err=>composerStatus(err.message||'Could not open'));
/* VS Code at a file or folder; none = the open session's folder. */
function openCode(target){if(deviceWay('code')==='app')return macReveal('code');return window.phiOpenCode?.(target||(current?.cwd?{path:current.cwd}:undefined))}
`;
