export function setupGroup({$,node,button,request}){
 const dialog=$('group'),invite=location.hash.slice(1)
 let gid=/^[a-f0-9]{48}$/.test(invite)?invite:null
 let timer,pending,version,active=false,loading=false,order
 $('open-group').onclick=()=>{
  $('shared-mode').hidden=!!gid
  $('join').textContent=gid?'Join group':'Create group'
  dialog.showModal()
  if(active)act('view')
 }
 $('exit-group').onclick=()=>dialog.close()
 dialog.onclose=()=>clearTimeout(timer)
 $('join').onclick=()=>act(gid?'join':'create',{shared:$('shared').checked,consent:$('consent').checked})
 $('search-group').onsubmit=e=>{e.preventDefault();act('search',{query:$('dish').value})}
 $('group-preview').onclick=()=>act('preview')
 $('group-confirm').onclick=()=>act('confirm',{confirmation_id:pending})
 $('new-group').onclick=()=>{history.replaceState(null,'','/');location.reload()}
 function describe(parent,d){
  const line=node(parent,'div',undefined,'line')
  node(line,'strong',(d.quantity?d.quantity+' × ':'')+d.name+' · ₹'+d.price*(d.quantity||1))
  node(line,'p',(d.for?'Added by '+d.for+' · ':'')+'Matches profile of '+(d.can_eat.join(', ')||'no one'))
  return line
 }
 function reset(){
  pending=null
  $('group-confirm').hidden=true
  $('approval').textContent=''
 }
 async function act(action,args={}){
  if(loading)return
  loading=true;clearTimeout(timer)
  try{
   const x=await request('group',{gid,action,...args})
   if(x.code==='RECONFIRMATION_REQUIRED'){
    pending=x.confirmation_id
    $('approval').textContent=x.message+'. Confirm ₹'+x.details.total+' again?'
    return
   }
   if(action==='search'){
    $('results').replaceChildren()
    for(const d of x.dishes)button(describe($('results'),d),'Add',()=>act('add',{dish_id:d.id}))
    if(!x.dishes.length)node($('results'),'p','No eligible open matches. Try a different dish.')
    return
   }
   active=true;gid=x.gid
   history.replaceState(null,'','#'+gid)
   $('invite').value=location.href
   $('lobby').hidden=true;$('room').hidden=false
   $('members').textContent=(x.shared?'Shared dishes':'Individual meals')+' · You are '+x.me+' · '+x.members.map(m=>m.label+(m.diet?' ('+[m.diet,...m.allergens].join(', ')+')':'')).join(' · ')
   if(x.version!==version||action==='confirm'){reset();$('results').replaceChildren()}
   version=x.version
   const list=$('group-cart')
   list.replaceChildren()
   if(x.order_id){
    order=x.order_id
    node(list,'strong','Order '+x.status+' · ₹'+x.total)
    if(x.host&&['PLACED','ACCEPTED'].includes(x.status))button(list,'Cancel order',()=>act('cancel',{order_id:order}))
   }else{
    node(list,'strong',x.items.length?x.restaurant.name+' · ₹'+x.total+' · '+x.eta+' min':'No items in the group cart')
    for(const d of x.items){
     const line=describe(list,d)
     if(x.host||d.for===x.me)button(line,'Remove',()=>act('remove',{dish_id:d.id}))
    }
    if(!x.allowed)node(list,'p','Preferences changed. Remove conflicting dishes before checkout.')
   }
   $('group-preview').hidden=!x.host||!x.items.length||!!x.order_id||!x.allowed
   if(action==='preview'){
    pending=x.confirmation_id
    $('group-confirm').hidden=false
    $('approval').textContent='Deliver to '+x.address+' · ₹'+x.total+' · '+x.eta+' min. '+x.reconfirm_reasons.join(', ')
   }
   if(action!=='view')$('group-error').textContent=''
  }catch(e){reset();$('group-error').textContent=e.message}
  finally{
   loading=false
   if(active&&dialog.open)timer=setTimeout(()=>order?act('track',{order_id:order}):act('view'),4000)
  }
 }
 if(gid)$('open-group').click()
}
