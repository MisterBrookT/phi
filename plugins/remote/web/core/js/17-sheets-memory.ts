// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`let pressTimer,pressedUntil=0;$("sessions").addEventListener('touchstart',e=>{const b=e.target.closest("[data-id]");if(!b)return;pressTimer=setTimeout(()=>{pressedUntil=Date.now()+600;sessionMenu(b.dataset.id)},550)},{passive:true});for(const n of ['touchend','touchmove','touchcancel'])$("sessions").addEventListener(n,()=>clearTimeout(pressTimer),{passive:true});
$("sessions").onclick=e=>{if(Date.now()<pressedUntil)return;const m=e.target.closest("[data-more]");if(m)return sessionMenu(m.dataset.more);const b=e.target.closest("[data-id]");if(b){const k=kbd;void open(b.dataset.id).then(()=>{if(k)readHere()})}};
function sheet(title,html){$('sheet').classList.remove('appearance-sheet','set-dialog','memory-sheet');if(!title&&!$('sheet').hidden&&$('sheetTitle').textContent==='Settings')setTimeout(()=>$('appearanceButton').focus());$('sheetTitle').textContent=title;$('sheetBody').innerHTML=html;$('sheet').hidden=!title;$('sheetShade').hidden=!title}
$('sheetShade').onclick=()=>sheet('');
/* Settings host (features/settings): the shared Settings component draws into this page's #sheet. */
const settingsHost={open(html){sheet('Settings',html);$('sheet').classList.add('appearance-sheet','set-dialog');return $('sheetBody')},close(){sheet('')},apply(){applyAppearance()}};
$('appearanceButton').onclick=()=>{if(typeof showSettings==='function')showSettings()};
// Appearance, per device: the theme (themes/*.ottytheme via core/css/00-theme.ts; Auto follows the system) and the font size.
function applyAppearance(){const root=document.documentElement;root.dataset.theme=themeNow();const fs=fontSizeValue();if(fs)root.style.setProperty('--size',fs+'px');else root.style.removeProperty('--size');root.style.setProperty('--wide-background','var(--wide-'+backgroundValue()+')');syncThemeColor()}
`;
