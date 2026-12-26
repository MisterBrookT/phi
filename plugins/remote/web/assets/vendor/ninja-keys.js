/* ninja-keys 1.2.2 (MIT, github.com/ssleptsov/ninja-keys) with lit 2.2.6 (BSD-3-Clause) and hotkeys-js 3.8.7 (MIT), one IIFE.
 * Vendored, not edited: the command palette (plugins/remote/web/core/js/16-palette.ts), served as /term/ninja-keys.js.
 * @material/mwc-icon is stubbed out: phi never uses mdIcon, so no Material Icons font is ever loaded.
 * Rebuild:
 *   mkdir /tmp/nk && cd /tmp/nk && npm init -y && npm i ninja-keys@1.2.2 esbuild@0.28.2
 *   echo "import 'ninja-keys';" > entry.js && echo "" > empty.js
 *   npx esbuild entry.js --bundle --minify --format=iife --alias:@material/mwc-icon=./empty.js --outfile=out.js
 *   then this header + out.js -> plugins/remote/web/assets/vendor/ninja-keys.js
 */
"use strict";(()=>{var p=(i,e,t)=>()=>{if(t)throw t[0];try{return i&&(e=i(i=0)),e}catch(s){throw t=[s],s}};var _i=(i,e)=>()=>{try{return e||i((e={exports:{}}).exports,e),e.exports}catch(t){throw e=0,t}};var pe,ue,Le,at,ee,lt,N,Be,fe,Ne=p(()=>{pe=window,ue=pe.ShadowRoot&&(pe.ShadyCSS===void 0||pe.ShadyCSS.nativeShadow)&&"adoptedStyleSheets"in Document.prototype&&"replace"in CSSStyleSheet.prototype,Le=Symbol(),at=new WeakMap,ee=class{constructor(e,t,s){if(this._$cssResult$=!0,s!==Le)throw Error("CSSResult is not constructable. Use `unsafeCSS` or `css` instead.");this.cssText=e,this.t=t}get styleSheet(){let e=this.o,t=this.t;if(ue&&e===void 0){let s=t!==void 0&&t.length===1;s&&(e=at.get(t)),e===void 0&&((this.o=e=new CSSStyleSheet).replaceSync(this.cssText),s&&at.set(t,e))}return e}toString(){return this.cssText}},lt=i=>new ee(typeof i=="string"?i:i+"",void 0,Le),N=(i,...e)=>{let t=i.length===1?i[0]:e.reduce(((s,o,n)=>s+(r=>{if(r._$cssResult$===!0)return r.cssText;if(typeof r=="number")return r;throw Error("Value passed to 'css' function must be a 'css' function result: "+r+". Use 'unsafeCSS' to pass non-literal values, but take care to ensure page security.")})(o)+i[n+1]),i[0]);return new ee(t,i,Le)},Be=(i,e)=>{ue?i.adoptedStyleSheets=e.map((t=>t instanceof CSSStyleSheet?t:t.styleSheet)):e.forEach((t=>{let s=document.createElement("style"),o=pe.litNonce;o!==void 0&&s.setAttribute("nonce",o),s.textContent=t.cssText,i.appendChild(s)}))},fe=ue?i=>i:i=>i instanceof CSSStyleSheet?(e=>{let t="";for(let s of e.cssRules)t+=s.cssText;return lt(t)})(i):i});var De,ve,ct,bi,dt,Ke,ht,Ie,ze,M,me=p(()=>{Ne();Ne();ve=window,ct=ve.trustedTypes,bi=ct?ct.emptyScript:"",dt=ve.reactiveElementPolyfillSupport,Ke={toAttribute(i,e){switch(e){case Boolean:i=i?bi:null;break;case Object:case Array:i=i==null?i:JSON.stringify(i)}return i},fromAttribute(i,e){let t=i;switch(e){case Boolean:t=i!==null;break;case Number:t=i===null?null:Number(i);break;case Object:case Array:try{t=JSON.parse(i)}catch{t=null}}return t}},ht=(i,e)=>e!==i&&(e==e||i==i),Ie={attribute:!0,type:String,converter:Ke,reflect:!1,hasChanged:ht},ze="finalized",M=class extends HTMLElement{constructor(){super(),this._$Ei=new Map,this.isUpdatePending=!1,this.hasUpdated=!1,this._$El=null,this._$Eu()}static addInitializer(e){var t;this.finalize(),((t=this.h)!==null&&t!==void 0?t:this.h=[]).push(e)}static get observedAttributes(){this.finalize();let e=[];return this.elementProperties.forEach(((t,s)=>{let o=this._$Ep(s,t);o!==void 0&&(this._$Ev.set(o,s),e.push(o))})),e}static createProperty(e,t=Ie){if(t.state&&(t.attribute=!1),this.finalize(),this.elementProperties.set(e,t),!t.noAccessor&&!this.prototype.hasOwnProperty(e)){let s=typeof e=="symbol"?Symbol():"__"+e,o=this.getPropertyDescriptor(e,s,t);o!==void 0&&Object.defineProperty(this.prototype,e,o)}}static getPropertyDescriptor(e,t,s){return{get(){return this[t]},set(o){let n=this[e];this[t]=o,this.requestUpdate(e,n,s)},configurable:!0,enumerable:!0}}static getPropertyOptions(e){return this.elementProperties.get(e)||Ie}static finalize(){if(this.hasOwnProperty(ze))return!1;this[ze]=!0;let e=Object.getPrototypeOf(this);if(e.finalize(),e.h!==void 0&&(this.h=[...e.h]),this.elementProperties=new Map(e.elementProperties),this._$Ev=new Map,this.hasOwnProperty("properties")){let t=this.properties,s=[...Object.getOwnPropertyNames(t),...Object.getOwnPropertySymbols(t)];for(let o of s)this.createProperty(o,t[o])}return this.elementStyles=this.finalizeStyles(this.styles),!0}static finalizeStyles(e){let t=[];if(Array.isArray(e)){let s=new Set(e.flat(1/0).reverse());for(let o of s)t.unshift(fe(o))}else e!==void 0&&t.push(fe(e));return t}static _$Ep(e,t){let s=t.attribute;return s===!1?void 0:typeof s=="string"?s:typeof e=="string"?e.toLowerCase():void 0}_$Eu(){var e;this._$E_=new Promise((t=>this.enableUpdating=t)),this._$AL=new Map,this._$Eg(),this.requestUpdate(),(e=this.constructor.h)===null||e===void 0||e.forEach((t=>t(this)))}addController(e){var t,s;((t=this._$ES)!==null&&t!==void 0?t:this._$ES=[]).push(e),this.renderRoot!==void 0&&this.isConnected&&((s=e.hostConnected)===null||s===void 0||s.call(e))}removeController(e){var t;(t=this._$ES)===null||t===void 0||t.splice(this._$ES.indexOf(e)>>>0,1)}_$Eg(){this.constructor.elementProperties.forEach(((e,t)=>{this.hasOwnProperty(t)&&(this._$Ei.set(t,this[t]),delete this[t])}))}createRenderRoot(){var e;let t=(e=this.shadowRoot)!==null&&e!==void 0?e:this.attachShadow(this.constructor.shadowRootOptions);return Be(t,this.constructor.elementStyles),t}connectedCallback(){var e;this.renderRoot===void 0&&(this.renderRoot=this.createRenderRoot()),this.enableUpdating(!0),(e=this._$ES)===null||e===void 0||e.forEach((t=>{var s;return(s=t.hostConnected)===null||s===void 0?void 0:s.call(t)}))}enableUpdating(e){}disconnectedCallback(){var e;(e=this._$ES)===null||e===void 0||e.forEach((t=>{var s;return(s=t.hostDisconnected)===null||s===void 0?void 0:s.call(t)}))}attributeChangedCallback(e,t,s){this._$AK(e,s)}_$EO(e,t,s=Ie){var o;let n=this.constructor._$Ep(e,s);if(n!==void 0&&s.reflect===!0){let r=(((o=s.converter)===null||o===void 0?void 0:o.toAttribute)!==void 0?s.converter:Ke).toAttribute(t,s.type);this._$El=e,r==null?this.removeAttribute(n):this.setAttribute(n,r),this._$El=null}}_$AK(e,t){var s;let o=this.constructor,n=o._$Ev.get(e);if(n!==void 0&&this._$El!==n){let r=o.getPropertyOptions(n),a=typeof r.converter=="function"?{fromAttribute:r.converter}:((s=r.converter)===null||s===void 0?void 0:s.fromAttribute)!==void 0?r.converter:Ke;this._$El=n,this[n]=a.fromAttribute(t,r.type),this._$El=null}}requestUpdate(e,t,s){let o=!0;e!==void 0&&(((s=s||this.constructor.getPropertyOptions(e)).hasChanged||ht)(this[e],t)?(this._$AL.has(e)||this._$AL.set(e,t),s.reflect===!0&&this._$El!==e&&(this._$EC===void 0&&(this._$EC=new Map),this._$EC.set(e,s))):o=!1),!this.isUpdatePending&&o&&(this._$E_=this._$Ej())}async _$Ej(){this.isUpdatePending=!0;try{await this._$E_}catch(t){Promise.reject(t)}let e=this.scheduleUpdate();return e!=null&&await e,!this.isUpdatePending}scheduleUpdate(){return this.performUpdate()}performUpdate(){var e;if(!this.isUpdatePending)return;this.hasUpdated,this._$Ei&&(this._$Ei.forEach(((o,n)=>this[n]=o)),this._$Ei=void 0);let t=!1,s=this._$AL;try{t=this.shouldUpdate(s),t?(this.willUpdate(s),(e=this._$ES)===null||e===void 0||e.forEach((o=>{var n;return(n=o.hostUpdate)===null||n===void 0?void 0:n.call(o)})),this.update(s)):this._$Ek()}catch(o){throw t=!1,this._$Ek(),o}t&&this._$AE(s)}willUpdate(e){}_$AE(e){var t;(t=this._$ES)===null||t===void 0||t.forEach((s=>{var o;return(o=s.hostUpdated)===null||o===void 0?void 0:o.call(s)})),this.hasUpdated||(this.hasUpdated=!0,this.firstUpdated(e)),this.updated(e)}_$Ek(){this._$AL=new Map,this.isUpdatePending=!1}get updateComplete(){return this.getUpdateComplete()}getUpdateComplete(){return this._$E_}shouldUpdate(e){return!0}update(e){this._$EC!==void 0&&(this._$EC.forEach(((t,s)=>this._$EO(s,this[s],t))),this._$EC=void 0),this._$Ek()}updated(e){}firstUpdated(e){}};M[ze]=!0,M.elementProperties=new Map,M.elementStyles=[],M.shadowRootOptions={mode:"open"},dt?.({ReactiveElement:M}),((De=ve.reactiveElementVersions)!==null&&De!==void 0?De:ve.reactiveElementVersions=[]).push("1.6.3")});function xt(i,e){if(!Array.isArray(i)||!i.hasOwnProperty("raw"))throw Error("invalid template strings array");return pt!==void 0?pt.createHTML(e):e}function z(i,e,t=i,s){var o,n,r,a;if(e===x)return e;let l=s!==void 0?(o=t._$Co)===null||o===void 0?void 0:o[s]:t._$Cl,c=se(e)?void 0:e._$litDirective$;return l?.constructor!==c&&((n=l?._$AO)===null||n===void 0||n.call(l,!1),c===void 0?l=void 0:(l=new c(i),l._$AT(i,t,s)),s!==void 0?((r=(a=t)._$Co)!==null&&r!==void 0?r:a._$Co=[])[s]=l:t._$Cl=l),l!==void 0&&(e=z(i,l._$AS(i,e.values),l,s)),e}var Ve,ye,W,pt,ge,O,Ge,$i,K,ie,se,_t,bt,qe,te,ut,ft,D,vt,mt,$t,At,A,Vi,x,m,yt,I,wt,oe,_e,F,V,be,Ai,$e,Ae,xe,kt,gt,jt,P=p(()=>{ye=window,W=ye.trustedTypes,pt=W?W.createPolicy("lit-html",{createHTML:i=>i}):void 0,ge="$lit$",O=`lit$${(Math.random()+"").slice(9)}$`,Ge="?"+O,$i=`<${Ge}>`,K=document,ie=()=>K.createComment(""),se=i=>i===null||typeof i!="object"&&typeof i!="function",_t=Array.isArray,bt=i=>_t(i)||typeof i?.[Symbol.iterator]=="function",qe=`[ 	
\f\r]`,te=/<(?:(!--|\/[^a-zA-Z])|(\/?[a-zA-Z][^>\s]*)|(\/?$))/g,ut=/-->/g,ft=/>/g,D=RegExp(`>|${qe}(?:([^\\s"'>=/]+)(${qe}*=${qe}*(?:[^ 	
\f\r"'\`<>=]|("|')|))|$)`,"g"),vt=/'/g,mt=/"/g,$t=/^(?:script|style|textarea|title)$/i,At=i=>(e,...t)=>({_$litType$:i,strings:e,values:t}),A=At(1),Vi=At(2),x=Symbol.for("lit-noChange"),m=Symbol.for("lit-nothing"),yt=new WeakMap,I=K.createTreeWalker(K,129,null,!1);wt=(i,e)=>{let t=i.length-1,s=[],o,n=e===2?"<svg>":"",r=te;for(let a=0;a<t;a++){let l=i[a],c,d,u=-1,h=0;for(;h<l.length&&(r.lastIndex=h,d=r.exec(l),d!==null);)h=r.lastIndex,r===te?d[1]==="!--"?r=ut:d[1]!==void 0?r=ft:d[2]!==void 0?($t.test(d[2])&&(o=RegExp("</"+d[2],"g")),r=D):d[3]!==void 0&&(r=D):r===D?d[0]===">"?(r=o??te,u=-1):d[1]===void 0?u=-2:(u=r.lastIndex-d[2].length,c=d[1],r=d[3]===void 0?D:d[3]==='"'?mt:vt):r===mt||r===vt?r=D:r===ut||r===ft?r=te:(r=D,o=void 0);let f=r===D&&i[a+1].startsWith("/>")?" ":"";n+=r===te?l+$i:u>=0?(s.push(c),l.slice(0,u)+ge+l.slice(u)+O+f):l+O+(u===-2?(s.push(void 0),a):f)}return[xt(i,n+(i[t]||"<?>")+(e===2?"</svg>":"")),s]},oe=class i{constructor({strings:e,_$litType$:t},s){let o;this.parts=[];let n=0,r=0,a=e.length-1,l=this.parts,[c,d]=wt(e,t);if(this.el=i.createElement(c,s),I.currentNode=this.el.content,t===2){let u=this.el.content,h=u.firstChild;h.remove(),u.append(...h.childNodes)}for(;(o=I.nextNode())!==null&&l.length<a;){if(o.nodeType===1){if(o.hasAttributes()){let u=[];for(let h of o.getAttributeNames())if(h.endsWith(ge)||h.startsWith(O)){let f=d[r++];if(u.push(h),f!==void 0){let v=o.getAttribute(f.toLowerCase()+ge).split(O),$=/([.?@])?(.*)/.exec(f);l.push({type:1,index:n,name:$[2],strings:v,ctor:$[1]==="."?be:$[1]==="?"?$e:$[1]==="@"?Ae:V})}else l.push({type:6,index:n})}for(let h of u)o.removeAttribute(h)}if($t.test(o.tagName)){let u=o.textContent.split(O),h=u.length-1;if(h>0){o.textContent=W?W.emptyScript:"";for(let f=0;f<h;f++)o.append(u[f],ie()),I.nextNode(),l.push({type:2,index:++n});o.append(u[h],ie())}}}else if(o.nodeType===8)if(o.data===Ge)l.push({type:2,index:n});else{let u=-1;for(;(u=o.data.indexOf(O,u+1))!==-1;)l.push({type:7,index:n}),u+=O.length-1}n++}}static createElement(e,t){let s=K.createElement("template");return s.innerHTML=e,s}};_e=class{constructor(e,t){this._$AV=[],this._$AN=void 0,this._$AD=e,this._$AM=t}get parentNode(){return this._$AM.parentNode}get _$AU(){return this._$AM._$AU}u(e){var t;let{el:{content:s},parts:o}=this._$AD,n=((t=e?.creationScope)!==null&&t!==void 0?t:K).importNode(s,!0);I.currentNode=n;let r=I.nextNode(),a=0,l=0,c=o[0];for(;c!==void 0;){if(a===c.index){let d;c.type===2?d=new F(r,r.nextSibling,this,e):c.type===1?d=new c.ctor(r,c.name,c.strings,this,e):c.type===6&&(d=new xe(r,this,e)),this._$AV.push(d),c=o[++l]}a!==c?.index&&(r=I.nextNode(),a++)}return I.currentNode=K,n}v(e){let t=0;for(let s of this._$AV)s!==void 0&&(s.strings!==void 0?(s._$AI(e,s,t),t+=s.strings.length-2):s._$AI(e[t])),t++}},F=class i{constructor(e,t,s,o){var n;this.type=2,this._$AH=m,this._$AN=void 0,this._$AA=e,this._$AB=t,this._$AM=s,this.options=o,this._$Cp=(n=o?.isConnected)===null||n===void 0||n}get _$AU(){var e,t;return(t=(e=this._$AM)===null||e===void 0?void 0:e._$AU)!==null&&t!==void 0?t:this._$Cp}get parentNode(){let e=this._$AA.parentNode,t=this._$AM;return t!==void 0&&e?.nodeType===11&&(e=t.parentNode),e}get startNode(){return this._$AA}get endNode(){return this._$AB}_$AI(e,t=this){e=z(this,e,t),se(e)?e===m||e==null||e===""?(this._$AH!==m&&this._$AR(),this._$AH=m):e!==this._$AH&&e!==x&&this._(e):e._$litType$!==void 0?this.g(e):e.nodeType!==void 0?this.$(e):bt(e)?this.T(e):this._(e)}k(e){return this._$AA.parentNode.insertBefore(e,this._$AB)}$(e){this._$AH!==e&&(this._$AR(),this._$AH=this.k(e))}_(e){this._$AH!==m&&se(this._$AH)?this._$AA.nextSibling.data=e:this.$(K.createTextNode(e)),this._$AH=e}g(e){var t;let{values:s,_$litType$:o}=e,n=typeof o=="number"?this._$AC(e):(o.el===void 0&&(o.el=oe.createElement(xt(o.h,o.h[0]),this.options)),o);if(((t=this._$AH)===null||t===void 0?void 0:t._$AD)===n)this._$AH.v(s);else{let r=new _e(n,this),a=r.u(this.options);r.v(s),this.$(a),this._$AH=r}}_$AC(e){let t=yt.get(e.strings);return t===void 0&&yt.set(e.strings,t=new oe(e)),t}T(e){_t(this._$AH)||(this._$AH=[],this._$AR());let t=this._$AH,s,o=0;for(let n of e)o===t.length?t.push(s=new i(this.k(ie()),this.k(ie()),this,this.options)):s=t[o],s._$AI(n),o++;o<t.length&&(this._$AR(s&&s._$AB.nextSibling,o),t.length=o)}_$AR(e=this._$AA.nextSibling,t){var s;for((s=this._$AP)===null||s===void 0||s.call(this,!1,!0,t);e&&e!==this._$AB;){let o=e.nextSibling;e.remove(),e=o}}setConnected(e){var t;this._$AM===void 0&&(this._$Cp=e,(t=this._$AP)===null||t===void 0||t.call(this,e))}},V=class{constructor(e,t,s,o,n){this.type=1,this._$AH=m,this._$AN=void 0,this.element=e,this.name=t,this._$AM=o,this.options=n,s.length>2||s[0]!==""||s[1]!==""?(this._$AH=Array(s.length-1).fill(new String),this.strings=s):this._$AH=m}get tagName(){return this.element.tagName}get _$AU(){return this._$AM._$AU}_$AI(e,t=this,s,o){let n=this.strings,r=!1;if(n===void 0)e=z(this,e,t,0),r=!se(e)||e!==this._$AH&&e!==x,r&&(this._$AH=e);else{let a=e,l,c;for(e=n[0],l=0;l<n.length-1;l++)c=z(this,a[s+l],t,l),c===x&&(c=this._$AH[l]),r||(r=!se(c)||c!==this._$AH[l]),c===m?e=m:e!==m&&(e+=(c??"")+n[l+1]),this._$AH[l]=c}r&&!o&&this.j(e)}j(e){e===m?this.element.removeAttribute(this.name):this.element.setAttribute(this.name,e??"")}},be=class extends V{constructor(){super(...arguments),this.type=3}j(e){this.element[this.name]=e===m?void 0:e}},Ai=W?W.emptyScript:"",$e=class extends V{constructor(){super(...arguments),this.type=4}j(e){e&&e!==m?this.element.setAttribute(this.name,Ai):this.element.removeAttribute(this.name)}},Ae=class extends V{constructor(e,t,s,o,n){super(e,t,s,o,n),this.type=5}_$AI(e,t=this){var s;if((e=(s=z(this,e,t,0))!==null&&s!==void 0?s:m)===x)return;let o=this._$AH,n=e===m&&o!==m||e.capture!==o.capture||e.once!==o.once||e.passive!==o.passive,r=e!==m&&(o===m||n);n&&this.element.removeEventListener(this.name,this,o),r&&this.element.addEventListener(this.name,this,e),this._$AH=e}handleEvent(e){var t,s;typeof this._$AH=="function"?this._$AH.call((s=(t=this.options)===null||t===void 0?void 0:t.host)!==null&&s!==void 0?s:this.element,e):this._$AH.handleEvent(e)}},xe=class{constructor(e,t,s){this.element=e,this.type=6,this._$AN=void 0,this._$AM=t,this.options=s}get _$AU(){return this._$AM._$AU}_$AI(e){z(this,e)}},kt={O:ge,P:O,A:Ge,C:1,M:wt,L:_e,R:bt,D:z,I:F,V,H:$e,N:Ae,U:be,F:xe},gt=ye.litHtmlPolyfillSupport;gt?.(oe,F),((Ve=ye.litHtmlVersions)!==null&&Ve!==void 0?Ve:ye.litHtmlVersions=[]).push("2.8.0");jt=(i,e,t)=>{var s,o;let n=(s=t?.renderBefore)!==null&&s!==void 0?s:e,r=n._$litPart$;if(r===void 0){let a=(o=t?.renderBefore)!==null&&o!==void 0?o:null;n._$litPart$=r=new F(e.insertBefore(ie(),a),a,void 0,t??{})}return r._$AI(i),r}});var Je,We,C,Et,St=p(()=>{me();me();P();P();C=class extends M{constructor(){super(...arguments),this.renderOptions={host:this},this._$Do=void 0}createRenderRoot(){var e,t;let s=super.createRenderRoot();return(e=(t=this.renderOptions).renderBefore)!==null&&e!==void 0||(t.renderBefore=s.firstChild),s}update(e){let t=this.render();this.hasUpdated||(this.renderOptions.isConnected=this.isConnected),super.update(e),this._$Do=jt(t,this.renderRoot,this.renderOptions)}connectedCallback(){var e;super.connectedCallback(),(e=this._$Do)===null||e===void 0||e.setConnected(!0)}disconnectedCallback(){var e;super.disconnectedCallback(),(e=this._$Do)===null||e===void 0||e.setConnected(!1)}render(){return x}};C.finalized=!0,C._$litElement$=!0,(Je=globalThis.litElementHydrateSupport)===null||Je===void 0||Je.call(globalThis,{LitElement:C});Et=globalThis.litElementPolyfillSupport;Et?.({LitElement:C});((We=globalThis.litElementVersions)!==null&&We!==void 0?We:globalThis.litElementVersions=[]).push("3.3.3")});var Q=p(()=>{me();P();St()});var Y,Ct=p(()=>{Y=i=>e=>typeof e=="function"?((t,s)=>(customElements.define(t,s),s))(i,e):((t,s)=>{let{kind:o,elements:n}=s;return{kind:o,elements:n,finisher(r){customElements.define(t,r)}}})(i,e)});function y(i){return(e,t)=>t!==void 0?wi(i,e,t):xi(i,e)}var xi,wi,Fe=p(()=>{xi=(i,e)=>e.kind==="method"&&e.descriptor&&!("value"in e.descriptor)?{...e,finisher(t){t.createProperty(e.key,i)}}:{kind:"field",key:Symbol(),placement:"own",descriptor:{},originalKey:e.key,initializer(){typeof e.initializer=="function"&&(this[e.key]=e.initializer.call(this))},finisher(t){t.createProperty(e.key,i)}},wi=(i,e,t)=>{e.constructor.createProperty(t,i)}});function R(i){return y({...i,state:!0})}var Ht=p(()=>{Fe();});var q=p(()=>{});var Pt=p(()=>{q();});var Tt=p(()=>{q();});var Mt=p(()=>{q();});var Ot=p(()=>{q();});var Qe,vs,Ye=p(()=>{q();vs=((Qe=window.HTMLSlotElement)===null||Qe===void 0?void 0:Qe.prototype.assignedElements)!=null?(i,e)=>i.assignedElements(e):(i,e)=>i.assignedNodes(e).filter((t=>t.nodeType===Node.ELEMENT_NODE))});var Rt=p(()=>{q();Ye();});var we=p(()=>{Ct();Fe();Ht();Pt();Tt();Mt();Ot();Ye();Rt()});var j,H,S,L=p(()=>{j={ATTRIBUTE:1,CHILD:2,PROPERTY:3,BOOLEAN_ATTRIBUTE:4,EVENT:5,ELEMENT:6},H=i=>(...e)=>({_$litDirective$:i,values:e}),S=class{constructor(e){}get _$AU(){return this._$AM._$AU}_$AT(e,t,s){this._$Ct=e,this._$AM=t,this._$Ci=s}_$AS(e,t){return this.update(e,t)}update(e,t){return this.render(...t)}}});var ki,ke,Ut,X,B,ji,je,Lt,Ee,Se=p(()=>{P();({I:ki}=kt),ke=i=>i.strings===void 0,Ut=()=>document.createComment(""),X=(i,e,t)=>{var s;let o=i._$AA.parentNode,n=e===void 0?i._$AB:e._$AA;if(t===void 0){let r=o.insertBefore(Ut(),n),a=o.insertBefore(Ut(),n);t=new ki(r,a,i,i.options)}else{let r=t._$AB.nextSibling,a=t._$AM,l=a!==i;if(l){let c;(s=t._$AQ)===null||s===void 0||s.call(t,i),t._$AM=i,t._$AP!==void 0&&(c=i._$AU)!==a._$AU&&t._$AP(c)}if(r!==n||l){let c=t._$AA;for(;c!==r;){let d=c.nextSibling;o.insertBefore(c,n),c=d}}}return t},B=(i,e,t=i)=>(i._$AI(e,t),i),ji={},je=(i,e=ji)=>i._$AH=e,Lt=i=>i._$AH,Ee=i=>{var e;(e=i._$AP)===null||e===void 0||e.call(i,!1,!0);let t=i._$AA,s=i._$AB.nextSibling;for(;t!==s;){let o=t.nextSibling;t.remove(),t=o}}});var Bt,Nt,Dt=p(()=>{P();L();Se();Bt=(i,e,t)=>{let s=new Map;for(let o=e;o<=t;o++)s.set(i[o],o);return s},Nt=H(class extends S{constructor(i){if(super(i),i.type!==j.CHILD)throw Error("repeat() can only be used in text expressions")}ct(i,e,t){let s;t===void 0?t=e:e!==void 0&&(s=e);let o=[],n=[],r=0;for(let a of i)o[r]=s?s(a,r):r,n[r]=t(a,r),r++;return{values:n,keys:o}}render(i,e,t){return this.ct(i,e,t).values}update(i,[e,t,s]){var o;let n=Lt(i),{values:r,keys:a}=this.ct(e,t,s);if(!Array.isArray(n))return this.ut=a,r;let l=(o=this.ut)!==null&&o!==void 0?o:this.ut=[],c=[],d,u,h=0,f=n.length-1,v=0,$=r.length-1;for(;h<=f&&v<=$;)if(n[h]===null)h++;else if(n[f]===null)f--;else if(l[h]===a[v])c[v]=B(n[h],r[v]),h++,v++;else if(l[f]===a[$])c[$]=B(n[f],r[$]),f--,$--;else if(l[h]===a[$])c[$]=B(n[h],r[$]),X(i,c[$+1],n[h]),h++,$--;else if(l[f]===a[v])c[v]=B(n[f],r[v]),X(i,n[h],n[f]),f--,v++;else if(d===void 0&&(d=Bt(a,v,$),u=Bt(l,h,f)),d.has(l[h]))if(d.has(l[f])){let T=u.get(a[v]),Ue=T!==void 0?n[T]:null;if(Ue===null){let rt=X(i,n[h]);B(rt,r[v]),c[v]=rt}else c[v]=B(Ue,r[v]),X(i,n[h],Ue),n[T]=null;v++}else Ee(n[f]),f--;else Ee(n[h]),h++;for(;v<=$;){let T=X(i,c[$+1]);B(T,r[v]),c[v++]=T}for(;h<=f;){let T=n[h++];T!==null&&Ee(T)}return this.ut=a,je(i,c),x}})});var It=p(()=>{Dt()});var Kt,zt=p(()=>{P();L();Se();Kt=H(class extends S{constructor(i){if(super(i),i.type!==j.PROPERTY&&i.type!==j.ATTRIBUTE&&i.type!==j.BOOLEAN_ATTRIBUTE)throw Error("The `live` directive is not allowed on child or event bindings");if(!ke(i))throw Error("`live` bindings can only contain a single expression")}render(i){return i}update(i,[e]){if(e===x||e===m)return e;let t=i.element,s=i.name;if(i.type===j.PROPERTY){if(e===t[s])return x}else if(i.type===j.BOOLEAN_ATTRIBUTE){if(!!e===t.hasAttribute(s))return x}else if(i.type===j.ATTRIBUTE&&t.getAttribute(s)===e+"")return x;return je(i),e}})});var Vt=p(()=>{zt()});function Ei(i){this._$AN!==void 0?(Ce(this),this._$AM=i,qt(this)):this._$AM=i}function Si(i,e=!1,t=0){let s=this._$AH,o=this._$AN;if(o!==void 0&&o.size!==0)if(e)if(Array.isArray(s))for(let n=t;n<s.length;n++)re(s[n],!1),Ce(s[n]);else s!=null&&(re(s,!1),Ce(s));else re(this,i)}var re,Ce,qt,Ci,He,Gt=p(()=>{Se();L();L();re=(i,e)=>{var t,s;let o=i._$AN;if(o===void 0)return!1;for(let n of o)(s=(t=n)._$AO)===null||s===void 0||s.call(t,e,!1),re(n,e);return!0},Ce=i=>{let e,t;do{if((e=i._$AM)===void 0)break;t=e._$AN,t.delete(i),i=e}while(t?.size===0)},qt=i=>{for(let e;e=i._$AM;i=e){let t=e._$AN;if(t===void 0)e._$AN=t=new Set;else if(t.has(i))break;t.add(i),Ci(e)}};Ci=i=>{var e,t,s,o;i.type==j.CHILD&&((e=(s=i)._$AP)!==null&&e!==void 0||(s._$AP=Si),(t=(o=i)._$AQ)!==null&&t!==void 0||(o._$AQ=Ei))},He=class extends S{constructor(){super(...arguments),this._$AN=void 0}_$AT(e,t,s){super._$AT(e,t,s),qt(this),this.isConnected=e._$AU}_$AO(e,t=!0){var s,o;e!==this.isConnected&&(this.isConnected=e,e?(s=this.reconnected)===null||s===void 0||s.call(this):(o=this.disconnected)===null||o===void 0||o.call(this)),t&&(re(this,e),Ce(this))}setValue(e){if(ke(this._$Ct))this._$Ct._$AI(e,this);else{let t=[...this._$Ct._$AH];t[this._$Ci]=e,this._$Ct._$AI(t,this,0)}}disconnected(){}reconnected(){}}});var Pe,Ze,Xe,Te,et=p(()=>{P();Gt();L();Pe=()=>new Ze,Ze=class{},Xe=new WeakMap,Te=H(class extends He{render(i){return m}update(i,[e]){var t;let s=e!==this.G;return s&&this.G!==void 0&&this.ot(void 0),(s||this.rt!==this.lt)&&(this.G=e,this.dt=(t=i.options)===null||t===void 0?void 0:t.host,this.ot(this.lt=i.element)),m}ot(i){var e;if(typeof this.G=="function"){let t=(e=this.dt)!==null&&e!==void 0?e:globalThis,s=Xe.get(t);s===void 0&&(s=new WeakMap,Xe.set(t,s)),s.get(this.G)!==void 0&&this.G.call(this.dt,void 0),s.set(this.G,i),i!==void 0&&this.G.call(this.dt,i)}else this.G.value=i}get rt(){var i,e,t;return typeof this.G=="function"?(e=Xe.get((i=this.dt)!==null&&i!==void 0?i:globalThis))===null||e===void 0?void 0:e.get(this.G):(t=this.G)===null||t===void 0?void 0:t.value}disconnected(){this.rt===this.lt&&this.ot(void 0)}reconnected(){this.ot(this.lt)}})});var ae,Jt=p(()=>{P();L();ae=H(class extends S{constructor(i){var e;if(super(i),i.type!==j.ATTRIBUTE||i.name!=="class"||((e=i.strings)===null||e===void 0?void 0:e.length)>2)throw Error("`classMap()` can only be used in the `class` attribute and must be the only part in the attribute.")}render(i){return" "+Object.keys(i).filter((e=>i[e])).join(" ")+" "}update(i,[e]){var t,s;if(this.it===void 0){this.it=new Set,i.strings!==void 0&&(this.nt=new Set(i.strings.join(" ").split(/\s/).filter((n=>n!==""))));for(let n in e)e[n]&&!(!((t=this.nt)===null||t===void 0)&&t.has(n))&&this.it.add(n);return this.render(e)}let o=i.element.classList;this.it.forEach((n=>{n in e||(o.remove(n),this.it.delete(n))}));for(let n in e){let r=!!e[n];r===this.it.has(n)||!((s=this.nt)===null||s===void 0)&&s.has(n)||(r?(o.add(n),this.it.add(n)):(o.remove(n),this.it.delete(n)))}return x}})});var tt=p(()=>{Jt()});function st(i,e,t){i.addEventListener?i.addEventListener(e,t,!1):i.attachEvent&&i.attachEvent("on".concat(e),function(){t(window.event)})}function Xt(i,e){for(var t=e.slice(0,e.length-1),s=0;s<t.length;s++)t[s]=i[t[s].toLowerCase()];return t}function Zt(i){typeof i!="string"&&(i=""),i=i.replace(/\s/g,"");for(var e=i.split(","),t=e.lastIndexOf("");t>=0;)e[t-1]+=",",e.splice(t,1),t=e.lastIndexOf("");return e}function Hi(i,e){for(var t=i.length>=e.length?i:e,s=i.length>=e.length?e:i,o=!0,n=0;n<t.length;n++)s.indexOf(t[n])===-1&&(o=!1);return o}function si(i){ti=i||"all"}function ce(){return ti||"all"}function Pi(){return g.slice(0)}function Ti(i){var e=i.target||i.srcElement,t=e.tagName,s=!0;return(e.isContentEditable||(t==="INPUT"||t==="TEXTAREA"||t==="SELECT")&&!e.readOnly)&&(s=!1),s}function Mi(i){return typeof i=="string"&&(i=Oe(i)),g.indexOf(i)!==-1}function Oi(i,e){var t,s;i||(i=ce());for(var o in w)if(Object.prototype.hasOwnProperty.call(w,o))for(t=w[o],s=0;s<t.length;)t[s].scope===i?t.splice(s,1):s++;ce()===i&&si(e||"all")}function Ri(i){var e=i.keyCode||i.which||i.charCode,t=g.indexOf(e);if(t>=0&&g.splice(t,1),i.key&&i.key.toLowerCase()==="meta"&&g.splice(0,g.length),(e===93||e===224)&&(e=91),e in k){k[e]=!1;for(var s in G)G[s]===e&&(U[s]=!1)}}function Ui(i){if(!i)Object.keys(w).forEach(function(r){return delete w[r]});else if(Array.isArray(i))i.forEach(function(r){r.key&&ot(r)});else if(typeof i=="object")i.key&&ot(i);else if(typeof i=="string"){for(var e=arguments.length,t=new Array(e>1?e-1:0),s=1;s<e;s++)t[s-1]=arguments[s];var o=t[0],n=t[1];typeof o=="function"&&(n=o,o=""),ot({key:i,scope:o,method:n,splitKey:"+"})}}function Ft(i,e,t){var s;if(e.scope===t||e.scope==="all"){s=e.mods.length>0;for(var o in k)Object.prototype.hasOwnProperty.call(k,o)&&(!k[o]&&e.mods.indexOf(+o)>-1||k[o]&&e.mods.indexOf(+o)===-1)&&(s=!1);(e.mods.length===0&&!k[16]&&!k[18]&&!k[17]&&!k[91]||s||e.shortcut==="*")&&e.method(i,e)===!1&&(i.preventDefault?i.preventDefault():i.returnValue=!1,i.stopPropagation&&i.stopPropagation(),i.cancelBubble&&(i.cancelBubble=!0))}}function Qt(i){var e=w["*"],t=i.keyCode||i.which||i.charCode;if(U.filter.call(this,i)){if((t===93||t===224)&&(t=91),g.indexOf(t)===-1&&t!==229&&g.push(t),["ctrlKey","altKey","shiftKey","metaKey"].forEach(function(f){var v=Wt[f];i[f]&&g.indexOf(v)===-1?g.push(v):!i[f]&&g.indexOf(v)>-1?g.splice(g.indexOf(v),1):f==="metaKey"&&i[f]&&g.length===3&&(i.ctrlKey||i.shiftKey||i.altKey||(g=g.slice(g.indexOf(v))))}),t in k){k[t]=!0;for(var s in G)G[s]===t&&(U[s]=!0);if(!e)return}for(var o in k)Object.prototype.hasOwnProperty.call(k,o)&&(k[o]=i[Wt[o]]);i.getModifierState&&!(i.altKey&&!i.ctrlKey)&&i.getModifierState("AltGraph")&&(g.indexOf(17)===-1&&g.push(17),g.indexOf(18)===-1&&g.push(18),k[17]=!0,k[18]=!0);var n=ce();if(e)for(var r=0;r<e.length;r++)e[r].scope===n&&(i.type==="keydown"&&e[r].keydown||i.type==="keyup"&&e[r].keyup)&&Ft(i,e[r],n);if(t in w){for(var a=0;a<w[t].length;a++)if((i.type==="keydown"&&w[t][a].keydown||i.type==="keyup"&&w[t][a].keyup)&&w[t][a].key){for(var l=w[t][a],c=l.splitKey,d=l.key.split(c),u=[],h=0;h<d.length;h++)u.push(Oe(d[h]));u.sort().join("")===g.sort().join("")&&Ft(i,l,n)}}}}function Li(i){return ii.indexOf(i)>-1}function U(i,e,t){g=[];var s=Zt(i),o=[],n="all",r=document,a=0,l=!1,c=!0,d="+";for(t===void 0&&typeof e=="function"&&(t=e),Object.prototype.toString.call(e)==="[object Object]"&&(e.scope&&(n=e.scope),e.element&&(r=e.element),e.keyup&&(l=e.keyup),e.keydown!==void 0&&(c=e.keydown),typeof e.splitKey=="string"&&(d=e.splitKey)),typeof e=="string"&&(n=e);a<s.length;a++)i=s[a].split(d),o=[],i.length>1&&(o=Xt(G,i)),i=i[i.length-1],i=i==="*"?"*":Oe(i),i in w||(w[i]=[]),w[i].push({keyup:l,keydown:c,scope:n,mods:o,shortcut:s[a],method:t,key:s[a],splitKey:d});typeof r<"u"&&!Li(r)&&window&&(ii.push(r),st(r,"keydown",function(u){Qt(u)}),st(window,"focus",function(){g=[]}),st(r,"keyup",function(u){Qt(u),Ri(u)}))}var it,ei,G,Wt,k,w,le,g,ti,ii,Oe,ot,nt,Me,Yt,E,oi=p(()=>{it=typeof navigator<"u"?navigator.userAgent.toLowerCase().indexOf("firefox")>0:!1;ei={backspace:8,tab:9,clear:12,enter:13,return:13,esc:27,escape:27,space:32,left:37,up:38,right:39,down:40,del:46,delete:46,ins:45,insert:45,home:36,end:35,pageup:33,pagedown:34,capslock:20,num_0:96,num_1:97,num_2:98,num_3:99,num_4:100,num_5:101,num_6:102,num_7:103,num_8:104,num_9:105,num_multiply:106,num_add:107,num_enter:108,num_subtract:109,num_decimal:110,num_divide:111,"\u21EA":20,",":188,".":190,"/":191,"`":192,"-":it?173:189,"=":it?61:187,";":it?59:186,"'":222,"[":219,"]":221,"\\":220},G={"\u21E7":16,shift:16,"\u2325":18,alt:18,option:18,"\u2303":17,ctrl:17,control:17,"\u2318":91,cmd:91,command:91},Wt={16:"shiftKey",18:"altKey",17:"ctrlKey",91:"metaKey",shiftKey:16,ctrlKey:17,altKey:18,metaKey:91},k={16:!1,18:!1,17:!1,91:!1},w={};for(le=1;le<20;le++)ei["f".concat(le)]=111+le;g=[],ti="all",ii=[],Oe=function(e){return ei[e.toLowerCase()]||G[e.toLowerCase()]||e.toUpperCase().charCodeAt(0)};ot=function(e){var t=e.key,s=e.scope,o=e.method,n=e.splitKey,r=n===void 0?"+":n,a=Zt(t);a.forEach(function(l){var c=l.split(r),d=c.length,u=c[d-1],h=u==="*"?"*":Oe(u);if(w[h]){s||(s=ce());var f=d>1?Xt(G,c):[];w[h]=w[h].map(function(v){var $=o?v.method===o:!0;return $&&v.scope===s&&Hi(v.mods,f)?{}:v})}})};nt={setScope:si,getScope:ce,deleteScope:Oi,getPressedKeyCodes:Pi,isPressed:Mi,filter:Ti,unbind:Ui};for(Me in nt)Object.prototype.hasOwnProperty.call(nt,Me)&&(U[Me]=nt[Me]);typeof window<"u"&&(Yt=window.hotkeys,U.noConflict=function(i){return i&&window.hotkeys===U&&(window.hotkeys=Yt),U},window.hotkeys=U);E=U});var ni=p(()=>{et()});var de,J,ri=p(()=>{Q();we();ni();de=function(i,e,t,s){var o=arguments.length,n=o<3?e:s===null?s=Object.getOwnPropertyDescriptor(e,t):s,r;if(typeof Reflect=="object"&&typeof Reflect.decorate=="function")n=Reflect.decorate(i,e,t,s);else for(var a=i.length-1;a>=0;a--)(r=i[a])&&(n=(o<3?r(n):o>3?r(e,t,n):r(e,t))||n);return o>3&&n&&Object.defineProperty(e,t,n),n},J=class extends C{constructor(){super(...arguments),this.placeholder="",this.hideBreadcrumbs=!1,this.breadcrumbHome="Home",this.breadcrumbs=[],this._inputRef=Pe()}render(){let e="";if(!this.hideBreadcrumbs){let t=[];for(let s of this.breadcrumbs)t.push(A`<button
            tabindex="-1"
            @click=${()=>this.selectParent(s)}
            class="breadcrumb"
          >
            ${s}
          </button>`);e=A`<div class="breadcrumb-list">
        <button
          tabindex="-1"
          @click=${()=>this.selectParent()}
          class="breadcrumb"
        >
          ${this.breadcrumbHome}
        </button>
        ${t}
      </div>`}return A`
      ${e}
      <div part="ninja-input-wrapper" class="search-wrapper">
        <input
          part="ninja-input"
          type="text"
          id="search"
          spellcheck="false"
          autocomplete="off"
          @input="${this._handleInput}"
          ${Te(this._inputRef)}
          placeholder="${this.placeholder}"
          class="search"
        />
      </div>
    `}setSearch(e){this._inputRef.value&&(this._inputRef.value.value=e)}focusSearch(){requestAnimationFrame(()=>this._inputRef.value.focus())}_handleInput(e){let t=e.target;this.dispatchEvent(new CustomEvent("change",{detail:{search:t.value},bubbles:!1,composed:!1}))}selectParent(e){this.dispatchEvent(new CustomEvent("setParent",{detail:{parent:e},bubbles:!0,composed:!0}))}firstUpdated(){this.focusSearch()}_close(){this.dispatchEvent(new CustomEvent("close",{bubbles:!0,composed:!0}))}};J.styles=N`
    :host {
      flex: 1;
      position: relative;
    }
    .search {
      padding: 1.25em;
      flex-grow: 1;
      flex-shrink: 0;
      margin: 0px;
      border: none;
      appearance: none;
      font-size: 1.125em;
      background: transparent;
      caret-color: var(--ninja-accent-color);
      color: var(--ninja-text-color);
      outline: none;
      font-family: var(--ninja-font-family);
    }
    .search::placeholder {
      color: var(--ninja-placeholder-color);
    }
    .breadcrumb-list {
      padding: 1em 4em 0 1em;
      display: flex;
      flex-direction: row;
      align-items: stretch;
      justify-content: flex-start;
      flex: initial;
    }

    .breadcrumb {
      background: var(--ninja-secondary-background-color);
      text-align: center;
      line-height: 1.2em;
      border-radius: var(--ninja-key-border-radius);
      border: 0;
      cursor: pointer;
      padding: 0.1em 0.5em;
      color: var(--ninja-secondary-text-color);
      margin-right: 0.5em;
      outline: none;
      font-family: var(--ninja-font-family);
    }

    .search-wrapper {
      display: flex;
      border-bottom: var(--ninja-separate-border);
    }
  `;de([y()],J.prototype,"placeholder",void 0);de([y({type:Boolean})],J.prototype,"hideBreadcrumbs",void 0);de([y()],J.prototype,"breadcrumbHome",void 0);de([y({type:Array})],J.prototype,"breadcrumbs",void 0);J=de([Y("ninja-header")],J)});var he,ai,li=p(()=>{P();L();he=class extends S{constructor(e){if(super(e),this.et=m,e.type!==j.CHILD)throw Error(this.constructor.directiveName+"() can only be used in child bindings")}render(e){if(e===m||e==null)return this.ft=void 0,this.et=e;if(e===x)return e;if(typeof e!="string")throw Error(this.constructor.directiveName+"() called with a non-string value");if(e===this.et)return this.ft;this.et=e;let t=[e];return t.raw=t,this.ft={_$litType$:this.constructor.resultType,strings:t,values:[]}}};he.directiveName="unsafeHTML",he.resultType=1;ai=H(he)});var ci=p(()=>{li()});function*di(i,e){let t=typeof e=="function";if(i!==void 0){let s=-1;for(let o of i)s>-1&&(yield t?e(s):e),s++,yield o}}var hi=p(()=>{});var pi=p(()=>{hi()});var Re,Z,ui=p(()=>{Q();we();tt();ci();pi();Re=function(i,e,t,s){var o=arguments.length,n=o<3?e:s===null?s=Object.getOwnPropertyDescriptor(e,t):s,r;if(typeof Reflect=="object"&&typeof Reflect.decorate=="function")n=Reflect.decorate(i,e,t,s);else for(var a=i.length-1;a>=0;a--)(r=i[a])&&(n=(o<3?r(n):o>3?r(e,t,n):r(e,t))||n);return o>3&&n&&Object.defineProperty(e,t,n),n},Z=class extends C{constructor(){super(),this.selected=!1,this.hotKeysJoinedView=!0,this.addEventListener("click",this.click)}ensureInView(){requestAnimationFrame(()=>this.scrollIntoView({block:"nearest"}))}click(){this.dispatchEvent(new CustomEvent("actionsSelected",{detail:this.action,bubbles:!0,composed:!0}))}updated(e){e.has("selected")&&this.selected&&this.ensureInView()}render(){let e;this.action.mdIcon?e=A`<mwc-icon part="ninja-icon" class="ninja-icon"
        >${this.action.mdIcon}</mwc-icon
      >`:this.action.icon&&(e=ai(this.action.icon||""));let t;this.action.hotkey&&(this.hotKeysJoinedView?t=this.action.hotkey.split(",").map(o=>{let n=o.split("+"),r=A`${di(n.map(a=>A`<kbd>${a}</kbd>`),"+")}`;return A`<div class="ninja-hotkey ninja-hotkeys">
            ${r}
          </div>`}):t=this.action.hotkey.split(",").map(o=>{let r=o.split("+").map(a=>A`<kbd class="ninja-hotkey">${a}</kbd>`);return A`<kbd class="ninja-hotkeys">${r}</kbd>`}));let s={selected:this.selected,"ninja-action":!0};return A`
      <div
        class="ninja-action"
        part="ninja-action ${this.selected?"ninja-selected":""}"
        class=${ae(s)}
      >
        ${e}
        <div class="ninja-title">${this.action.title}</div>
        ${t}
      </div>
    `}};Z.styles=N`
    :host {
      display: flex;
      width: 100%;
    }
    .ninja-action {
      padding: 0.75em 1em;
      display: flex;
      border-left: 2px solid transparent;
      align-items: center;
      justify-content: start;
      outline: none;
      transition: color 0s ease 0s;
      width: 100%;
    }
    .ninja-action.selected {
      cursor: pointer;
      color: var(--ninja-selected-text-color);
      background-color: var(--ninja-selected-background);
      border-left: 2px solid var(--ninja-accent-color);
      outline: none;
    }
    .ninja-action.selected .ninja-icon {
      color: var(--ninja-selected-text-color);
    }
    .ninja-icon {
      font-size: var(--ninja-icon-size);
      max-width: var(--ninja-icon-size);
      max-height: var(--ninja-icon-size);
      margin-right: 1em;
      color: var(--ninja-icon-color);
      margin-right: 1em;
      position: relative;
    }

    .ninja-title {
      flex-shrink: 0.01;
      margin-right: 0.5em;
      flex-grow: 1;
      font-size: 0.8125em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ninja-hotkeys {
      flex-shrink: 0;
      width: min-content;
      display: flex;
    }

    .ninja-hotkeys kbd {
      font-family: inherit;
    }
    .ninja-hotkey {
      background: var(--ninja-secondary-background-color);
      padding: 0.06em 0.25em;
      border-radius: var(--ninja-key-border-radius);
      text-transform: capitalize;
      color: var(--ninja-secondary-text-color);
      font-size: 0.75em;
      font-family: inherit;
    }

    .ninja-hotkey + .ninja-hotkey {
      margin-left: 0.5em;
    }
    .ninja-hotkeys + .ninja-hotkeys {
      margin-left: 1em;
    }
  `;Re([y({type:Object})],Z.prototype,"action",void 0);Re([y({type:Boolean})],Z.prototype,"selected",void 0);Re([y({type:Boolean})],Z.prototype,"hotKeysJoinedView",void 0);Z=Re([Y("ninja-action")],Z)});var fi,vi=p(()=>{Q();fi=A` <div class="modal-footer" slot="footer">
  <span class="help">
    <svg
      version="1.0"
      class="ninja-examplekey"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1280 1280"
    >
      <path
        d="M1013 376c0 73.4-.4 113.3-1.1 120.2a159.9 159.9 0 0 1-90.2 127.3c-20 9.6-36.7 14-59.2 15.5-7.1.5-121.9.9-255 1h-242l95.5-95.5 95.5-95.5-38.3-38.2-38.2-38.3-160 160c-88 88-160 160.4-160 161 0 .6 72 73 160 161l160 160 38.2-38.3 38.3-38.2-95.5-95.5-95.5-95.5h251.1c252.9 0 259.8-.1 281.4-3.6 72.1-11.8 136.9-54.1 178.5-116.4 8.6-12.9 22.6-40.5 28-55.4 4.4-12 10.7-36.1 13.1-50.6 1.6-9.6 1.8-21 2.1-132.8l.4-122.2H1013v110z"
      />
    </svg>

    to select
  </span>
  <span class="help">
    <svg
      xmlns="http://www.w3.org/2000/svg"
      class="ninja-examplekey"
      viewBox="0 0 24 24"
    >
      <path d="M0 0h24v24H0V0z" fill="none" />
      <path
        d="M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z"
      />
    </svg>
    <svg
      xmlns="http://www.w3.org/2000/svg"
      class="ninja-examplekey"
      viewBox="0 0 24 24"
    >
      <path d="M0 0h24v24H0V0z" fill="none" />
      <path d="M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z" />
    </svg>
    to navigate
  </span>
  <span class="help">
    <span class="ninja-examplekey esc">esc</span>
    to close
  </span>
  <span class="help">
    <svg
      xmlns="http://www.w3.org/2000/svg"
      class="ninja-examplekey backspace"
      viewBox="0 0 20 20"
      fill="currentColor"
    >
      <path
        fill-rule="evenodd"
        d="M6.707 4.879A3 3 0 018.828 4H15a3 3 0 013 3v6a3 3 0 01-3 3H8.828a3 3 0 01-2.12-.879l-4.415-4.414a1 1 0 010-1.414l4.414-4.414zm4 2.414a1 1 0 00-1.414 1.414L10.586 10l-1.293 1.293a1 1 0 101.414 1.414L12 11.414l1.293 1.293a1 1 0 001.414-1.414L13.414 10l1.293-1.293a1 1 0 00-1.414-1.414L12 8.586l-1.293-1.293z"
        clip-rule="evenodd"
      />
    </svg>
    move to parent
  </span>
</div>`});var mi,yi=p(()=>{Q();mi=N`
  :host {
    --ninja-width: 640px;
    --ninja-backdrop-filter: none;
    --ninja-overflow-background: rgba(255, 255, 255, 0.5);
    --ninja-text-color: rgb(60, 65, 73);
    --ninja-font-size: 16px;
    --ninja-top: 20%;

    --ninja-key-border-radius: 0.25em;
    --ninja-accent-color: rgb(110, 94, 210);
    --ninja-secondary-background-color: rgb(239, 241, 244);
    --ninja-secondary-text-color: rgb(107, 111, 118);

    --ninja-selected-background: rgb(248, 249, 251);

    --ninja-icon-color: var(--ninja-secondary-text-color);
    --ninja-icon-size: 1.2em;
    --ninja-separate-border: 1px solid var(--ninja-secondary-background-color);

    --ninja-modal-background: #fff;
    --ninja-modal-shadow: rgb(0 0 0 / 50%) 0px 16px 70px;

    --ninja-actions-height: 300px;
    --ninja-group-text-color: rgb(144, 149, 157);

    --ninja-footer-background: rgba(242, 242, 242, 0.4);

    --ninja-placeholder-color: #8e8e8e;

    font-size: var(--ninja-font-size);

    --ninja-z-index: 1;
  }

  :host(.dark) {
    --ninja-backdrop-filter: none;
    --ninja-overflow-background: rgba(0, 0, 0, 0.7);
    --ninja-text-color: #7d7d7d;

    --ninja-modal-background: rgba(17, 17, 17, 0.85);
    --ninja-accent-color: rgb(110, 94, 210);
    --ninja-secondary-background-color: rgba(51, 51, 51, 0.44);
    --ninja-secondary-text-color: #888;

    --ninja-selected-text-color: #eaeaea;
    --ninja-selected-background: rgba(51, 51, 51, 0.44);

    --ninja-icon-color: var(--ninja-secondary-text-color);
    --ninja-separate-border: 1px solid var(--ninja-secondary-background-color);

    --ninja-modal-shadow: 0 16px 70px rgba(0, 0, 0, 0.2);

    --ninja-group-text-color: rgb(144, 149, 157);

    --ninja-footer-background: rgba(30, 30, 30, 85%);
  }

  .modal {
    display: none;
    position: fixed;
    z-index: var(--ninja-z-index);
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    overflow: auto;
    background: var(--ninja-overflow-background);
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    -webkit-backdrop-filter: var(--ninja-backdrop-filter);
    backdrop-filter: var(--ninja-backdrop-filter);
    text-align: left;
    color: var(--ninja-text-color);
    font-family: var(--ninja-font-family);
  }
  .modal.visible {
    display: block;
  }

  .modal-content {
    position: relative;
    top: var(--ninja-top);
    margin: auto;
    padding: 0;
    display: flex;
    flex-direction: column;
    flex-shrink: 1;
    -webkit-box-flex: 1;
    flex-grow: 1;
    min-width: 0px;
    will-change: transform;
    background: var(--ninja-modal-background);
    border-radius: 0.5em;
    box-shadow: var(--ninja-modal-shadow);
    max-width: var(--ninja-width);
    overflow: hidden;
  }

  .bump {
    animation: zoom-in-zoom-out 0.2s ease;
  }

  @keyframes zoom-in-zoom-out {
    0% {
      transform: scale(0.99);
    }
    50% {
      transform: scale(1.01, 1.01);
    }
    100% {
      transform: scale(1, 1);
    }
  }

  .ninja-github {
    color: var(--ninja-keys-text-color);
    font-weight: normal;
    text-decoration: none;
  }

  .actions-list {
    max-height: var(--ninja-actions-height);
    overflow: auto;
    scroll-behavior: smooth;
    position: relative;
    margin: 0;
    padding: 0.5em 0;
    list-style: none;
    scroll-behavior: smooth;
  }

  .group-header {
    height: 1.375em;
    line-height: 1.375em;
    padding-left: 1.25em;
    padding-top: 0.5em;
    text-overflow: ellipsis;
    white-space: nowrap;
    overflow: hidden;
    font-size: 0.75em;
    line-height: 1em;
    color: var(--ninja-group-text-color);
    margin: 1px 0;
  }

  .modal-footer {
    background: var(--ninja-footer-background);
    padding: 0.5em 1em;
    display: flex;
    /* font-size: 0.75em; */
    border-top: var(--ninja-separate-border);
    color: var(--ninja-secondary-text-color);
  }

  .modal-footer .help {
    display: flex;
    margin-right: 1em;
    align-items: center;
    font-size: 0.75em;
  }

  .ninja-examplekey {
    background: var(--ninja-secondary-background-color);
    padding: 0.06em 0.25em;
    border-radius: var(--ninja-key-border-radius);
    color: var(--ninja-secondary-text-color);
    width: 1em;
    height: 1em;
    margin-right: 0.5em;
    font-size: 1.25em;
    fill: currentColor;
  }
  .ninja-examplekey.esc {
    width: auto;
    height: auto;
    font-size: 1.1em;
  }
  .ninja-examplekey.backspace {
    opacity: 0.7;
  }
`});var b,_,gi=p(()=>{Q();we();It();Vt();et();tt();oi();ri();ui();vi();yi();b=function(i,e,t,s){var o=arguments.length,n=o<3?e:s===null?s=Object.getOwnPropertyDescriptor(e,t):s,r;if(typeof Reflect=="object"&&typeof Reflect.decorate=="function")n=Reflect.decorate(i,e,t,s);else for(var a=i.length-1;a>=0;a--)(r=i[a])&&(n=(o<3?r(n):o>3?r(e,t,n):r(e,t))||n);return o>3&&n&&Object.defineProperty(e,t,n),n},_=class extends C{constructor(){super(...arguments),this.placeholder="Type a command or search...",this.disableHotkeys=!1,this.hideBreadcrumbs=!1,this.openHotkey="cmd+k,ctrl+k",this.navigationUpHotkey="up,shift+tab",this.navigationDownHotkey="down,tab",this.closeHotkey="esc",this.goBackHotkey="backspace",this.selectHotkey="enter",this.hotKeysJoinedView=!1,this.noAutoLoadMdIcons=!1,this.data=[],this.visible=!1,this._bump=!0,this._actionMatches=[],this._search="",this._flatData=[],this._headerRef=Pe()}open(e={}){this._bump=!0,this.visible=!0,this._headerRef.value.focusSearch(),this._actionMatches.length>0&&(this._selected=this._actionMatches[0]),this.setParent(e.parent)}close(){this._bump=!1,this.visible=!1}setParent(e){e?this._currentRoot=e:this._currentRoot=void 0,this._selected=void 0,this._search="",this._headerRef.value.setSearch("")}get breadcrumbs(){var e;let t=[],s=(e=this._selected)===null||e===void 0?void 0:e.parent;if(s)for(t.push(s);s;){let o=this._flatData.find(n=>n.id===s);o?.parent&&t.push(o.parent),s=o?o.parent:void 0}return t.reverse()}connectedCallback(){super.connectedCallback(),this.noAutoLoadMdIcons||document.fonts.load("24px Material Icons","apps").then(()=>{}),this._registerInternalHotkeys()}disconnectedCallback(){super.disconnectedCallback(),this._unregisterInternalHotkeys()}_flattern(e,t){let s=[];return e||(e=[]),e.map(o=>{let n=o.children&&o.children.some(a=>typeof a=="string"),r={...o,parent:o.parent||t};return n||(r.children&&r.children.length&&(t=o.id,s=[...s,...r.children]),r.children=r.children?r.children.map(a=>a.id):[]),r}).concat(s.length?this._flattern(s,t):s)}update(e){e.has("data")&&!this.disableHotkeys&&(this._flatData=this._flattern(this.data),this._flatData.filter(t=>!!t.hotkey).forEach(t=>{E(t.hotkey,s=>{s.preventDefault(),t.handler&&t.handler(t)})})),super.update(e)}_registerInternalHotkeys(){this.openHotkey&&E(this.openHotkey,e=>{e.preventDefault(),this.visible?this.close():this.open()}),this.selectHotkey&&E(this.selectHotkey,e=>{this.visible&&(e.preventDefault(),this._actionSelected(this._actionMatches[this._selectedIndex]))}),this.goBackHotkey&&E(this.goBackHotkey,e=>{this.visible&&(this._search||(e.preventDefault(),this._goBack()))}),this.navigationDownHotkey&&E(this.navigationDownHotkey,e=>{this.visible&&(e.preventDefault(),this._selectedIndex>=this._actionMatches.length-1?this._selected=this._actionMatches[0]:this._selected=this._actionMatches[this._selectedIndex+1])}),this.navigationUpHotkey&&E(this.navigationUpHotkey,e=>{this.visible&&(e.preventDefault(),this._selectedIndex===0?this._selected=this._actionMatches[this._actionMatches.length-1]:this._selected=this._actionMatches[this._selectedIndex-1])}),this.closeHotkey&&E(this.closeHotkey,()=>{this.visible&&this.close()})}_unregisterInternalHotkeys(){this.openHotkey&&E.unbind(this.openHotkey),this.selectHotkey&&E.unbind(this.selectHotkey),this.goBackHotkey&&E.unbind(this.goBackHotkey),this.navigationDownHotkey&&E.unbind(this.navigationDownHotkey),this.navigationUpHotkey&&E.unbind(this.navigationUpHotkey),this.closeHotkey&&E.unbind(this.closeHotkey)}_actionFocused(e,t){this._selected=e,t.target.ensureInView()}_onTransitionEnd(){this._bump=!1}_goBack(){let e=this.breadcrumbs.length>1?this.breadcrumbs[this.breadcrumbs.length-2]:void 0;this.setParent(e)}render(){let e={bump:this._bump,"modal-content":!0},t={visible:this.visible,modal:!0},o=this._flatData.filter(a=>{var l;let c=new RegExp(this._search,"gi"),d=a.title.match(c)||((l=a.keywords)===null||l===void 0?void 0:l.match(c));return(!this._currentRoot&&this._search||a.parent===this._currentRoot)&&d}).reduce((a,l)=>a.set(l.section,[...a.get(l.section)||[],l]),new Map);this._actionMatches=[...o.values()].flat(),this._actionMatches.length>0&&this._selectedIndex===-1&&(this._selected=this._actionMatches[0]),this._actionMatches.length===0&&(this._selected=void 0);let n=a=>A` ${Nt(a,l=>l.id,l=>{var c;return A`<ninja-action
            exportparts="ninja-action,ninja-selected,ninja-icon"
            .selected=${Kt(l.id===((c=this._selected)===null||c===void 0?void 0:c.id))}
            .hotKeysJoinedView=${this.hotKeysJoinedView}
            @mouseover=${d=>this._actionFocused(l,d)}
            @actionsSelected=${d=>this._actionSelected(d.detail)}
            .action=${l}
          ></ninja-action>`})}`,r=[];return o.forEach((a,l)=>{let c=l?A`<div class="group-header">${l}</div>`:void 0;r.push(A`${c}${n(a)}`)}),A`
      <div @click=${this._overlayClick} class=${ae(t)}>
        <div class=${ae(e)} @animationend=${this._onTransitionEnd}>
          <ninja-header
            exportparts="ninja-input,ninja-input-wrapper"
            ${Te(this._headerRef)}
            .placeholder=${this.placeholder}
            .hideBreadcrumbs=${this.hideBreadcrumbs}
            .breadcrumbs=${this.breadcrumbs}
            @change=${this._handleInput}
            @setParent=${a=>this.setParent(a.detail.parent)}
            @close=${this.close}
          >
          </ninja-header>
          <div class="modal-body">
            <div class="actions-list" part="actions-list">${r}</div>
          </div>
          <slot name="footer"> ${fi} </slot>
        </div>
      </div>
    `}get _selectedIndex(){return this._selected?this._actionMatches.indexOf(this._selected):-1}_actionSelected(e){var t;if(this.dispatchEvent(new CustomEvent("selected",{detail:{search:this._search,action:e},bubbles:!0,composed:!0})),!!e){if(e.children&&((t=e.children)===null||t===void 0?void 0:t.length)>0&&(this._currentRoot=e.id,this._search=""),this._headerRef.value.setSearch(""),this._headerRef.value.focusSearch(),e.handler){let s=e.handler(e);s?.keepOpen||this.close()}this._bump=!0}}async _handleInput(e){this._search=e.detail.search,await this.updateComplete,this.dispatchEvent(new CustomEvent("change",{detail:{search:this._search,actions:this._actionMatches},bubbles:!0,composed:!0}))}_overlayClick(e){var t;!((t=e.target)===null||t===void 0)&&t.classList.contains("modal")&&this.close()}};_.styles=[mi];b([y({type:String})],_.prototype,"placeholder",void 0);b([y({type:Boolean})],_.prototype,"disableHotkeys",void 0);b([y({type:Boolean})],_.prototype,"hideBreadcrumbs",void 0);b([y()],_.prototype,"openHotkey",void 0);b([y()],_.prototype,"navigationUpHotkey",void 0);b([y()],_.prototype,"navigationDownHotkey",void 0);b([y()],_.prototype,"closeHotkey",void 0);b([y()],_.prototype,"goBackHotkey",void 0);b([y()],_.prototype,"selectHotkey",void 0);b([y({type:Boolean})],_.prototype,"hotKeysJoinedView",void 0);b([y({type:Boolean})],_.prototype,"noAutoLoadMdIcons",void 0);b([y({type:Array,hasChanged(){return!0}})],_.prototype,"data",void 0);b([R()],_.prototype,"visible",void 0);b([R()],_.prototype,"_bump",void 0);b([R()],_.prototype,"_actionMatches",void 0);b([R()],_.prototype,"_search",void 0);b([R()],_.prototype,"_currentRoot",void 0);b([R()],_.prototype,"_flatData",void 0);b([R()],_.prototype,"breadcrumbs",null);b([R()],_.prototype,"_selected",void 0);_=b([Y("ninja-keys")],_)});var Bi=_i(()=>{gi()});Bi();})();
/*! Bundled license information:

@lit/reactive-element/css-tag.js:
  (**
   * @license
   * Copyright 2019 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

@lit/reactive-element/reactive-element.js:
lit-html/lit-html.js:
lit-element/lit-element.js:
@lit/reactive-element/decorators/custom-element.js:
@lit/reactive-element/decorators/property.js:
@lit/reactive-element/decorators/state.js:
@lit/reactive-element/decorators/base.js:
@lit/reactive-element/decorators/event-options.js:
@lit/reactive-element/decorators/query.js:
@lit/reactive-element/decorators/query-all.js:
@lit/reactive-element/decorators/query-async.js:
@lit/reactive-element/decorators/query-assigned-nodes.js:
lit-html/directive.js:
lit-html/directives/repeat.js:
lit-html/async-directive.js:
lit-html/directives/unsafe-html.js:
  (**
   * @license
   * Copyright 2017 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

@lit/reactive-element/decorators/query-assigned-elements.js:
lit-html/directives/join.js:
  (**
   * @license
   * Copyright 2021 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

lit-html/directive-helpers.js:
lit-html/directives/live.js:
lit-html/directives/ref.js:
  (**
   * @license
   * Copyright 2020 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

lit-html/directives/class-map.js:
  (**
   * @license
   * Copyright 2018 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

hotkeys-js/dist/hotkeys.esm.js:
  (*!
   * hotkeys-js v3.8.7
   * A simple micro-library for defining and dispatching keyboard shortcuts. It has no dependencies.
   * 
   * Copyright (c) 2021 kenny wong <wowohoo@qq.com>
   * http://jaywcjlove.github.io/hotkeys
   * 
   * Licensed under the MIT license.
   *)
*/
