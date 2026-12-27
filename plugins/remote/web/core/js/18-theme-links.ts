import { AUTO_DARK, AUTO_LIGHT, WIDE_BACKGROUND, themeLabel, themeMode } from "../css/00-theme.ts";
import { themeFiles } from "../../themes/index.ts";

// Phone page script, verbatim, in page order (split, brook 11-10).
export default String.raw`/* The window top (status bar, iPadOS windowed title area) takes theme-color: keep it the page's own background in every palette and in dark mode (brook 11-02: a white strip above the dark header). */function alignRows(){const f=$('form'),i=$('input');if(!f||!i)return;const c=getComputedStyle(i),x=i.getBoundingClientRect().left+parseFloat(c.paddingLeft)+parseFloat(c.borderLeftWidth)-f.getBoundingClientRect().left-parseFloat(getComputedStyle(f).paddingLeft);if(x>=0)f.style.setProperty('--text-x',Math.round(x)+'px')}if(window.ResizeObserver)setTimeout(()=>{new ResizeObserver(alignRows).observe($('input'));new ResizeObserver(alignRows).observe($('form'));alignRows()},0);addEventListener('resize',alignRows);
function syncThemeColor(){const bg=getComputedStyle(document.body||document.documentElement).backgroundColor||getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();if(!bg)return;let m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement('meta');m.name='theme-color';document.head.append(m)}if(m.content!==bg)m.content=bg;document.documentElement.style.backgroundColor=bg}matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>setTimeout(syncThemeColor,0));
// Font size (brook 12-04): one size for the whole page, like Otty's single font-size. Default = the theme's font.size;
// a pick (12-18px) is per device in localStorage phiFontSize. ⌘+ / ⌘− step it.
const fontSizes=[12,13,14,15,16,17,18];
function fontSizeValue(){try{const v=+localStorage.phiFontSize;return fontSizes.includes(v)?v:0}catch{return 0}}
function setFontSize(v){try{if(v)localStorage.phiFontSize=String(v);else delete localStorage.phiFontSize}catch{}applyAppearance();const on=fontSizeValue()||themeFontSize();for(const x of document.querySelectorAll('select[data-font-size]'))x.value=String(on)}
const themeFontSize=()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-size'))||14;
function stepText(down){const now=fontSizeValue()||themeFontSize(),i=fontSizes.indexOf(now);setFontSize(fontSizes[Math.max(0,Math.min(fontSizes.length-1,(i<0?2:i)+(down?-1:1)))])}
keyRun.textBigger=()=>stepText(false);keyRun.textSmaller=()=>stepText(true);
/* What a wide page paints behind its panels (--wide-*, 00-theme.ts), per device in localStorage phiBackground. */
const backgrounds=[['fields','Soft colours'],['wash','Quiet']];
function backgroundValue(){try{const v=localStorage.phiBackground;return backgrounds.some(b=>b[0]===v)?v:'${WIDE_BACKGROUND}'}catch{return '${WIDE_BACKGROUND}'}}
function setBackground(v){try{localStorage.phiBackground=v}catch{}applyAppearance()}
/* Theme (brook 12-05): Auto (system light/dark -> the Mac's remote.theme.light / remote.theme.dark, default glass-light /
   glass-dark, from GET /api/theme) or one .ottytheme by name. Stored per device in localStorage phiTheme. */
let phiThemes=${JSON.stringify(Object.entries(themeFiles).map(([n,t])=>[n,themeLabel(n,t),themeMode(t)]))};
let autoThemes={light:'${AUTO_LIGHT}',dark:'${AUTO_DARK}'};try{Object.assign(autoThemes,JSON.parse(localStorage.phiAutoThemes||'{}'))}catch{}
function themeValue(){try{const v=localStorage.phiTheme;return phiThemes.some(t=>t[0]===v)?v:'auto'}catch{return 'auto'}}
function themeNow(){const v=themeValue();if(v!=='auto')return v;const n=autoThemes[matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'];return phiThemes.some(t=>t[0]===n)?n:(matchMedia('(prefers-color-scheme: dark)').matches?'${AUTO_DARK}':'${AUTO_LIGHT}')}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{if(themeValue()==='auto')applyAppearance()});
async function loadAutoThemes(){/* brook 12-06: no token yet (login page) = no call; connect() asks again. */if(!token)return;try{const r=await api(pagePath('getTheme')+'?ui');if(r&&r.light&&r.dark){if(Array.isArray(r.themes))phiThemes=r.themes;applySharedUi(r);autoThemes={light:r.light,dark:r.dark};try{localStorage.phiAutoThemes=JSON.stringify(autoThemes)}catch{}applyAppearance()}}catch{}}
// The Theme and Font size rows live in Settings (features/settings/js/20-settings.ts).
applyAppearance();loadAutoThemes();setInterval(loadAutoThemes,5000);
`;
