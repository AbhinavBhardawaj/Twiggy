import {setupGroup} from './group.js'
const $=id=>document.getElementById(id)
function node(parent,tag,text,cls){
 const el=document.createElement(tag)
 if(text!==undefined)el.textContent=text
 if(cls)el.className=cls
 parent.append(el)
 return el
}
function button(parent,label,action,cls){
 const b=node(parent,'button',label,cls)
 b.onclick=action
 return b
}
const messages=$('messages'),account=$('account'),form=$('profile')
let mode,profile,busy=false,orderId,timer,stream,lastStatus
const bubble=(text,cls='')=>node(messages,'div',text,'bubble '+cls)
async function request(path,data={}){
 const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const x=await r.json()
 if(!r.ok||x.code&&x.code!=='RECONFIRMATION_REQUIRED')throw Error(x.message||x.error||'Check the form and retry.')
 return x
}
function dialog(m){
 mode=m
 $('title').textContent=m==='profile'?'Profile & MCP':'Welcome to Twiggy'
 $('save').textContent={demo:'Start demo',profile:'Save preferences',signup:'Create account',login:'Sign in'}[m]
 $('hint').textContent=m==='login'?'Sign in to restore your cart.':'Tell me what works for you. Delivery times are estimated from the city centre.'
 $('credentials').hidden=['profile','demo'].includes(m)
 $('manage').hidden=$('dismiss').hidden=m!=='profile'
 $('modes').hidden=m==='profile'
 $('prefs').hidden=m==='login'
 $('warning').textContent=''
 $('secret').value=''
 $('secret').hidden=true
 $('endpoint').textContent=location.origin+'/mcp'
 for(const e of form.elements)if(e.name&&profile&&Object.hasOwn(profile,e.name))e.value=profile[e.name]
 if(!account.open)account.showModal()
}
account.oncancel=e=>{if(!profile)e.preventDefault()}
$('dismiss').onclick=()=>account.close()
$('settings').onclick=()=>dialog('profile')
$('sheet').onclick=()=>{$('bag').classList.add('active');$('close').focus()}
$('close').onclick=()=>{$('bag').classList.remove('active');$('sheet').focus()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&$('bag').classList.contains('active'))$('close').click()})
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>dialog(b.dataset.mode))
document.querySelectorAll('[data-prompt]').forEach(b=>b.onclick=()=>send(b.dataset.prompt))
form.onsubmit=async e=>{
 e.preventDefault()
 const data=Object.fromEntries(new FormData(form))
 data.allergens=data.allergens.split(',').map(x=>x.trim()).filter(Boolean)
 data.budget=Number(data.budget)
 if(!data.address)delete data.address
 try{
  $('save').disabled=true
  await request(mode,data)
  form.elements.password.value=''
  await refresh()
  account.close()
  initGroup()
 }catch(err){$('warning').textContent=err.message}
 finally{$('save').disabled=false}
}
for(const key of ['issue','revoke','logout'])$(key).onclick=async()=>{
 try{
  const x=await request(key==='issue'?'token':key)
  if(key==='logout')return location.reload()
  $('secret').hidden=false
  $('secret').value=x.token||'Tokens revoked.'
 }catch(e){$('warning').textContent=e.message}
}
function row(parent,left,right,cls=''){
 const r=node(parent,'div',undefined,'row '+cls)
 node(r,'span',left);node(r,'span',right)
 return r
}
async function refresh(){
 const x=await request('tools/view_cart')
 profile=x.profile
 $('location').textContent=profile.city+' / '+({veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',nonveg:'Non-veg'}[profile.diet])+' / INR '+profile.budget
 if(!orderId&&x.last_order_id){orderId=x.last_order_id;track()}
 $('city').textContent='⌖ '+profile.city
 const count=x.items.reduce((n,i)=>n+i.quantity,0)
 $('count').textContent=count+(count===1?' item':' items')
 $('sheet').textContent='Your cart · '+count+(count===1?' item':' items')+' · ₹'+x.total
 const cart=$('cart')
 cart.replaceChildren()
 if(!count){
  const empty=node(cart,'div',undefined,'empty')
  empty.innerHTML='<svg viewBox="0 0 200 156" aria-hidden="true"><ellipse cx="100" cy="134" rx="52" ry="6" fill="#081327"/><circle cx="100" cy="76" r="68" fill="#1a3356"/><g stroke-linecap="round" fill="none" stroke-width="5"><path d="M74 53q-11-10 1-22M95 50q-12-11 0-24" stroke="#91b4ea"/><path d="m114 72 45-55m-34 57 46-44" stroke="#ff756d"/><path d="M43 69h114q-5 53-57 53T43 69Z" fill="#a1fa58" stroke="#caff9d"/><path d="M81 86v4m38-4v4m-26 6q7 8 14 0" stroke="#102137"/><path d="M28 49h13m-6-7v14m128 42h10m-5-5v10" stroke="#b0d4ff" stroke-width="3"/></g><circle cx="65" cy="93" r="4" fill="#ff756d"/><circle cx="135" cy="93" r="4" fill="#ff756d"/></svg>'
  node(empty,'h3','Your cart is empty')
  node(empty,'p','Pick a meal to see the price and delivery time here.')
 }else{
  node(cart,'h3',x.restaurant.name)
  node(cart,'p',x.restaurant.is_open?x.eta+' min · '+profile.address:'Closed · remove items to start over')
  for(const d of x.items){
   const line=node(cart,'div',undefined,'line')
   row(line,d.name,'₹'+d.price*d.quantity)
   node(line,'p',d.veg_type+' · Spice '+d.spice_level+'/5')
   const r=node(line,'div',undefined,'row')
   button(r,'−',()=>change(d,-1));node(r,'span',d.quantity);button(r,'+',()=>change(d,1))
  }
  row(cart,'Fees','₹'+x.fee)
  row(cart,'Total','₹'+x.total,'total')
  node(cart,'p','Budget ₹'+profile.budget+' · '+(x.total>profile.budget?'Needs extra approval':'Within budget'))
  if(!x.allowed)node(cart,'p','This cart conflicts with your current profile.')
  button(cart,'Review order',()=>send('preview'),'primary wide')
 }
 const rules=$('rules')
 rules.replaceChildren()
 node(rules,'h3','Your preferences')
 node(rules,'p',[profile.diet,x.constraints.diet,...new Set([...profile.allergens,...(x.constraints.exclude_allergens||[])].map(a=>'No listed '+a))].filter(Boolean).join(' · '))
 if(x.constraints.max_total)node(rules,'p','Cart limit INR '+x.constraints.max_total)
 if(x.constraints.max_eta)node(rules,'p','Delivery within '+x.constraints.max_eta+' min')
 node(rules,'p',profile.city+' · ₹'+profile.budget+' budget')
}
async function change(d,delta){
 if(busy)return
 try{
  await request('tools/add_to_cart',{dish_id:d.id,mode:'set',quantity:d.quantity+delta})
  await refresh()
  if($('cart').querySelector('.line'))await send('preview')
 }catch(e){bubble(e.message);$('bag').classList.remove('active')}
}
function display(event){
 if(event.error)return bubble(event.error)
 const {name,result}=event
 if(!name&&result.usage?.calls){
  const u=result.usage
  const label=u.mode==='model'?'Local model':'Rules fallback'
  const tokens=u.missingUsage?'usage unavailable':(u.inputTokens+u.outputTokens)+' tokens'
  node(messages,'small',label+' / '+u.calls+' calls / '+u.modelMs+' ms / '+tokens)
 }
 if(!name&&spoken&&result.message&&window.speechSynthesis){
  spoken=false
  const utterance=new SpeechSynthesisUtterance(result.message)
  utterance.lang='en-IN'
  window.speechSynthesis.speak(utterance)
 }
 if(name){
  const detail=node(messages,'details')
  const summary=name==='search_restaurants'?result.count+' matches · '+Object.values(result.hidden||{}).reduce((a,b)=>a+b,0)+' filtered':name.replaceAll('_',' ')
  node(detail,'summary',result.code||summary)
  node(detail,'pre',JSON.stringify(event,null,2))
 }else if(result.kind==='preview'||result.kind==='reconfirm'){
  const card=node(messages,'div',undefined,'preview')
  node(card,'strong',result.kind==='preview'?'Review your order':'Extra approval required')
  for(const d of result.data.items||[])row(card,d.quantity+' × '+d.name,'₹'+d.price*d.quantity)
  if(result.data.eta)node(card,'p',result.data.eta+' min · '+result.data.restaurant.name)
  if(result.data.profile){
   const {profile,constraints,total}=result.data
   const labels=[profile.diet,constraints.diet,...new Set([...profile.allergens,...(constraints.exclude_allergens||[])].map(v=>'No listed '+v))].filter(Boolean)
   labels.push('INR '+total+' of '+profile.budget)
   node(card,'p',labels.join(' / '))
  }
  node(card,'div',result.message)
  button(card,'Confirm',()=>send('yes'),'primary')
  button(card,'Edit',()=>send('edit'))
 }else{
  bubble(result.message,result.kind==='blocked'?'alert':'')
  if(result.data?.order_id){orderId=result.data.order_id;track()}
 }
 messages.scrollTop=messages.scrollHeight
}
function track(){
 stream?.close()
 clearTimeout(timer)
 if(!window.EventSource)return poll()
 stream=new EventSource('/api/orders/'+orderId+'/events')
 stream.onmessage=e=>{
  const x=JSON.parse(e.data)
  if(!x.status){stream.close();return}
  renderStatus(x)
  if(['DELIVERED','CANCELLED'].includes(x.status))stream.close()
 }
 stream.onerror=()=>{stream.close();poll()}
}
async function poll(){
 clearTimeout(timer)
 try{
  const x=await request('tools/track_order',{order_id:orderId})
  renderStatus(x)
  if(!['CANCELLED','DELIVERED'].includes(x.status))timer=setTimeout(poll,5000)
 }catch(e){bubble(e.message)}
}
function renderStatus(x){
  if(lastStatus!==x.status){
   if(lastStatus&&x.status!=='PLACED')bubble('Order update - '+x.status.replaceAll('_',' '))
   lastStatus=x.status
  }
  const panel=$('order')
  panel.replaceChildren()
  node(panel,'h3',x.status.replaceAll('_',' ')+' · ₹'+x.total)
  if(['PLACED','ACCEPTED'].includes(x.status))button(panel,'Cancel order',()=>send('cancel order'),'danger')

}
async function send(text){
 if(!text.trim()||busy)return
 busy=true
 $('bag').classList.remove('active')
 messages.querySelectorAll('.preview button').forEach(b=>b.disabled=true)
 $('send').disabled=true
 $('prompt').value=''
 document.querySelector('.intro').hidden=true
 bubble(text,'mine')
 const loading=bubble('Checking your cart…')
 messages.scrollTop=messages.scrollHeight
 try{
  const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})})
  if(!r.ok)throw Error('Unable to start chat. Check your session.')
  let buffer=''
  for await(const chunk of r.body.pipeThrough(new TextDecoderStream())){
   buffer+=chunk
   const events=buffer.split('\n\n')
   buffer=events.pop()
   for(const e of events)if(e.startsWith('data: '))display(JSON.parse(e.slice(6)))
  }
  await refresh()
 }catch(e){bubble(e.message)}
 finally{loading.remove();busy=false;$('send').disabled=false;$('prompt').focus();messages.scrollTop=messages.scrollHeight}
}
$('composer').onsubmit=e=>{e.preventDefault();send($('prompt').value)}
let groupStarted=false
function initGroup(){
 if(!groupStarted){groupStarted=true;setupGroup({$,node,button,request})}
}
refresh().then(initGroup).catch(()=>dialog('demo'))
// Dictation only fills the composer. Sending and confirming stay explicit.
let spoken=false
const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
if(Speech){
 const voice=$('voice')
 voice.hidden=false
 voice.title='Dictate in English or Hinglish. Your browser may send speech to its recognition service.'
 voice.onclick=()=>{
  if(busy||!confirm('Your browser may process speech online. Dictate one message and hear the reply aloud?'))return
  const recognition=new Speech()
  recognition.lang='en-IN'
  recognition.onstart=()=>{voice.disabled=true;voice.textContent='Listening'}
  recognition.onresult=e=>{
   $('prompt').value=e.results[0][0].transcript
   spoken=true
   $('prompt').focus()
  }
  recognition.onerror=()=>bubble('Dictation unavailable. You can still type your request.')
  recognition.onend=()=>{voice.disabled=false;voice.textContent='Mic'}
  recognition.start()
 }
}
