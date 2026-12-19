function element(tag, text, className) {
  const e=document.createElement(tag);
  if(text) e.textContent=text;
  if(className) e.className=className;
  return e;
}
function button(label, action){
  const b=element('button',label);
  b.type='button';
  b.onclick=action;
  return b;
}
export async function directory(section){
  const group=section.dataset.network;
  const url='/api/network/'+group;
  const root=element('div',null,'network-body');
  section.querySelector('.network-body').replaceWith(root);
  const message=element('p','Loading directory…');
  message.setAttribute('role','status');
  root.append(message);
  let people,editable;
  try {
    const response=await fetch(url,{cache:'no-store'});
    if(!response.ok) throw Error();
    ({people,editable}=await response.json());
  } catch {
    message.textContent='Unable to load this directory. Check your session and try again.';
    root.append(button('Retry',()=>directory(section)));
    return;
  }
  function list(){
    root.replaceChildren(message);
    message.textContent=editable?'Private directory · Only selected profiles appear in DEMO.':'Read-only directory';
    if(editable) root.append(button(group==='talent'?'+ Add person':'+ Add recruiter',()=>edit({})));
    const cards=element('div',null,'network-grid');
    const archive=element('details');
    archive.append(element('summary','Archived contacts'));
    for(const p of people){
      const card=element('article');
      card.append(element('h3',p.name));
      if(p.role||p.company) card.append(element('p',[p.role,p.company].filter(Boolean).join(' · ')));
      if(p.linkedin){
        const link=element('a','LinkedIn profile ↗');
        link.href=p.linkedin;
        link.target='_blank';
        link.rel='noopener noreferrer';
        card.append(link);
      }
      if(editable){
        if(p.focus) card.append(element('p',p.focus));
        if(p.status) card.append(element('p',p.status));
        if(p.date) card.append(element('p','Next contact · '+p.date));
        card.append(element('small',p.visible?'Shown in DEMO':'Private'),button('View / edit',()=>edit(p)));
      }
      (p.archived?archive:cards).append(card);
    }
    if(!cards.children.length) cards.append(element('p','No profiles listed yet.'));
    root.append(cards);
    if(editable&&archive.children.length>1) root.append(archive);
  }
  function edit(person){
    const form=element('form');
    const grid=element('div',null,'network-grid');
    for(const [key,label,type] of [
      ['name','Full name *'],['company','Organization'],['role','Position'],['linkedin','LinkedIn profile','url'],
      ['email','Email','email'],['phone','Phone','tel'],['focus',group==='talent'?'Skills and interests':'Recruiting specialties'],
      ['status','Relationship'],['source','How you connected'],['date','Next engagement','date'],['notes','Private notes']
    ]){
      const wrap=element('label',label);
      const input=element(key==='notes'?'textarea':'input');
      if(key!=='notes') input.type=type||'text';
      input.required=key==='name';
      input.name=key;
      input.value=person[key]||'';
      wrap.append(input);
      grid.append(wrap);
    }
    const check=element('input');
    check.type='checkbox';
    check.checked=!!person.visible;
    const visibility=element('label',' Show name, organization, position and LinkedIn profile in DEMO');
    visibility.prepend(check);
    const save=element('button','Save');
    save.type='submit';
    const error=element('p');
    error.setAttribute('role','alert');
    form.append(grid,visibility,error,save,button('Cancel',list));
    if(person.id) form.append(button(person.archived?'Restore privately':'Archive',()=>submit({...person,archived:!person.archived,visible:false})));
    async function submit(data){
      const buttons=form.querySelectorAll('button');
      buttons.forEach(b=>b.disabled=true);
      try {
        const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
        if(response.ok) return directory(section);
        error.textContent=(await response.json()).error;
      }catch{error.textContent='Save failed. Check your session and try again.'}
      buttons.forEach(b=>b.disabled=false);
    }
    form.onsubmit=e=>{
      e.preventDefault();
      submit({...person,...Object.fromEntries(new FormData(form)),visible:check.checked});
    };
    root.replaceChildren(form);
    form.querySelector('input').focus();
  }
  list();
}
