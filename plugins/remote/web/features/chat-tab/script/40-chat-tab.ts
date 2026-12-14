// New page: the chat tab kind (brook 12-12, docs/page-plugins.md). A pi session opens as a terminal (pi's own screen) by
// default; right-click > Open as Chat opens it here instead: today's chat page for that session, in a frame (/v1/, the
// same code, not a copy). Chat tabs are saved with the page layout (ui.chats: [{id, session, name}]).
export default String.raw`
tabKind({id:'chat',label:'Chat',list:async()=>(ui.chats||[]),
  async open({session,name}){if(!session)throw Error('a chat tab needs a pi session');const c={id:'chat-'+session,session,name:name||'',created:Date.now()};
    ui.chats=[...(ui.chats||[]).filter(x=>x.id!==c.id),c];await saveUi(['chats']);return c},
  rows:()=>(ui.chats||[]).map(c=>({id:c.id,kind:'chat',created:c.created||0,updated:c.created||0,program:'pi',folder:'',running:false,doneAt:0,session:{id:c.session,name:(c.name||c.session.slice(0,8))+' (chat)'}})),
  async mount(info,el){const f=document.createElement('iframe');f.className='chat-frame';f.title='Chat';f.src='/v1/?session='+encodeURIComponent(info.session)+location.hash;el.append(f);
    return{id:info.id,focus:()=>f.focus(),resize:()=>{},dispose:()=>f.remove(),close:()=>{ui.chats=(ui.chats||[]).filter(x=>x.id!==info.id);void saveUi(['chats'])}}}});
`;
