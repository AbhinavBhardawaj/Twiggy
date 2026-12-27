import {setupGroup} from './group.js'
import {picture} from './art.js'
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
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===m))
 $('secret').value=''
 $('secret').hidden=true
 $('endpoint').textContent=location.origin+'/mcp'
 for(const e of form.elements)if(e.name&&profile&&Object.hasOwn(profile,e.name))e.value=profile[e.name]
 chips()
 if(!account.open)account.showModal()
}
account.oncancel=e=>{if(!profile)e.preventDefault()}
$('dismiss').onclick=()=>account.close()
$('settings').onclick=()=>dialog('profile')
$('sheet').onclick=()=>{$('bag').classList.add('active');$('close').focus()}
$('close').onclick=()=>{$('bag').classList.remove('active');$('sheet').focus()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&$('bag').classList.contains('active'))$('close').click()})
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>dialog(b.dataset.mode))
// Suggestions follow the local clock. They are only prompts, so every check still applies.
function moment(){
 const h=new Date().getHours()
 const [label,ideas]=h>=5&&h<11?['Good morning. Breakfast ideas:',[['🥞','South Indian breakfast','show me south indian food'],['🍚','Something light','show me something light under 300'],['🌶️','Spicy under ₹300','Something spicy under 300 in 30 minutes']]]:
  h<16&&h>=11?['Lunch time. Popular picks:',[['🍛','Biryani for one','show me biryani'],['🥗','Light Jain lunch','A light Jain lunch'],['🌶️','Spicy under ₹300','Something spicy under 300 in 30 minutes']]]:
  h<19&&h>=16?['Evening snack ideas:',[['🥙','Street food','show me street food under 200'],['🍰','Dessert under ₹150','A dessert under 150'],['🌶️','Something spicy','show me something spicy']]]:
  ['Dinner ideas:',[['🍜','Noodles','show me noodles'],['🍛','Paneer under ₹450','show me paneer under 450'],['🍰','Dessert under ₹150','A dessert under 150']]]
 $('moment').textContent=label
 $('ideas').replaceChildren()
 for(const [icon,text,prompt] of ideas){
  const b=button($('ideas'),'',()=>send(prompt))
  node(b,'span',icon).setAttribute('aria-hidden','true')
  b.append(text)
 }
}
moment()
const common=['Peanut','Tree nut','Dairy','Gluten','Egg','Soy','Fish','Shellfish']
const typed=()=>form.elements.allergens.value.split(',').map(x=>x.trim()).filter(Boolean)
const key=x=>x.toLowerCase().replace(/[_-]/g,' ')
function chips(){
 $('allergy').replaceChildren()
 for(const name of common){
  const on=typed().some(x=>key(x)===key(name))
  button($('allergy'),name,()=>{
   form.elements.allergens.value=(on?typed().filter(x=>key(x)!==key(name)):[...typed(),name]).join(', ')
   chips();[...$('allergy').children].find(b=>b.textContent===name).focus()
  }).setAttribute('aria-pressed',on)
 }
 for(const b of $('allergy').children)b.type='button'
}
form.elements.allergens.oninput=chips
// A default "City centre" address follows the city. A typed address stays.
form.elements.city.onchange=()=>{
 const field=form.elements.address
 if(/^(Bengaluru|Mumbai|Hyderabad|Chennai|Delhi|Pune) centre$/.test(field.value))field.value=form.elements.city.value+' centre'
}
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
 $('location').textContent=profile.city+' / '+({veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',nonveg:'Non-veg'}[profile.diet])+' / ₹'+profile.budget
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
   const line=node(cart,'div',undefined,'line item')
   line.append(picture(d.name,'small'))
   const box=node(line,'div')
   row(box,d.name,'₹'+d.price*d.quantity)
   facts(box,d)
   const r=node(box,'div',undefined,'row stepper')
   button(r,'−',()=>change(d,-1)).setAttribute('aria-label','Remove one '+d.name);node(r,'span',d.quantity);button(r,'+',()=>change(d,1)).setAttribute('aria-label','Add one '+d.name)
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
 if(x.constraints.max_total)node(rules,'p','Cart limit ₹'+x.constraints.max_total)
 if(x.constraints.max_eta)node(rules,'p','Delivery within '+x.constraints.max_eta+' min')
 node(rules,'p',profile.city+' · ₹'+profile.budget+' budget')
}
const dietName={veg:'Veg',egg:'Contains egg',nonveg:'Non-veg'}
function facts(parent,d){
 const line=node(parent,'div',undefined,'facts')
 node(line,'span',dietName[d.veg_type]||d.veg_type,'diet '+d.veg_type)
 if(d.jain_friendly)node(line,'span','Jain-friendly','fact')
 if(d.rating)node(line,'span','★ '+d.rating,'fact')
 const spice=node(line,'span',undefined,'spice')
 spice.setAttribute('role','img')
 spice.setAttribute('aria-label','Spice '+d.spice_level+' of 5')
 for(let i=1;i<=5;i++)node(spice,'i',undefined,i<=d.spice_level?'on':'')
 if(d.eta)node(line,'span',d.eta+' min','fact')
}
// Cards carry the limits from the request, and the server checks them again on add.
function cards(result){
 const list=node(messages,'div',undefined,'cards')
 result.choices.forEach((d,index)=>{
  const card=node(list,'article',undefined,'card')
  card.append(picture(d.name))
  const body=node(card,'div',undefined,'card-body')
  node(body,'h3',(index+1)+'. '+d.name)
  if(d.restaurant)node(body,'p',d.restaurant)
  facts(body,d)
  node(body,'p',d.allergens.length?'Contains '+d.allergens.join(', ').replaceAll('_',' '):'No listed allergens','small-note')
  const foot=node(body,'div',undefined,'row')
  const price=node(foot,'strong','₹'+d.price)
  const step=node(foot,'div',undefined,'row stepper')
  let quantity=result.quantity||1
  const less=button(step,'−',()=>update(-1)),label=node(step,'span'),more=button(step,'+',()=>update(1))
  less.setAttribute('aria-label','Fewer '+d.name);more.setAttribute('aria-label','More '+d.name)
  const update=n=>{quantity=Math.min(20,Math.max(1,quantity+n));label.textContent=quantity;price.textContent='₹'+d.price*quantity;less.disabled=quantity===1}
  update(0)
  button(foot,'Add',()=>addCard(d,quantity,result.limits),'primary')
 })
}
async function addCard(d,quantity,limits={}){
 if(busy)return
 try{
  await request('tools/add_to_cart',{dish_id:d.id,quantity,...limits})
  await refresh()
  await send('preview')
 }catch(e){bubble(e.message,'alert');messages.scrollTop=messages.scrollHeight}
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
  const label=(u.mode==='model'?(u.provider==='hosted'?'Hosted model':'Local model'):u.fallback==='no_results'?'Model searched, nothing matched':'Rules used, model '+(u.fallback||'unavailable').replaceAll('_',' '))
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
  const summary=name==='search_restaurants'?'Searched the menu · '+result.count+' matches · '+Object.values(result.hidden||{}).reduce((a,b)=>a+b,0)+' hidden by your preferences':{view_cart:'Read your cart',get_menu:'Read a menu',add_to_cart:'Updated your cart',preview_order:'Checked the order',place_order:'Placed the order',track_order:'Checked delivery',cancel_order:'Cancelled the order'}[name]||name
  node(detail,'summary',result.code?'Stopped by a safety rule · '+result.code.replaceAll('_',' ').toLowerCase():summary)
  node(detail,'pre',JSON.stringify(event,null,2))
 }else if(result.kind==='preview'||result.kind==='reconfirm'){
  const card=node(messages,'div',undefined,'preview')
  node(card,'strong',result.kind==='preview'?'Review your order':'Extra approval required')
  for(const d of result.data.items||[])row(card,d.quantity+' × '+d.name,'₹'+d.price*d.quantity)
  if(result.data.eta)node(card,'p',result.data.eta+' min · '+result.data.restaurant.name)
  if(result.data.profile){
   const {profile,constraints,total}=result.data
   const labels=[profile.diet,constraints.diet,...new Set([...profile.allergens,...(constraints.exclude_allergens||[])].map(v=>'No listed '+v))].filter(Boolean)
   labels.push('₹'+total+' of ₹'+profile.budget)
   node(card,'p',labels.join(' / '))
  }
  node(card,'div',result.message)
  button(card,'Confirm',()=>send('yes'),'primary')
  button(card,'Edit',()=>send('edit'))
 }else{
  bubble(result.message,result.kind==='blocked'?'alert':'')
  if(result.choices)cards(result)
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
   if(lastStatus&&x.status!=='PLACED')bubble('Order update: '+x.status.replaceAll('_',' ').toLowerCase())
   lastStatus=x.status
  }
  const panel=$('order')
  panel.replaceChildren()
  const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'],at=stages.indexOf(x.status)
  const name=s=>s.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())
  node(panel,'h3',name(x.status)+' · ₹'+x.total)
  if(at>=0){
   const line=node(panel,'ol',undefined,'timeline')
   stages.forEach((s,i)=>{
    const step=node(line,'li',name(s),i<at||s==='DELIVERED'&&i===at?'done':i===at?'now':'')
    if(i===at)step.setAttribute('aria-current','step')
   })
   if(at<4)node(panel,'p','Estimated '+x.eta+' min from order time.')
  }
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
 const loading=bubble('','typing')
 loading.setAttribute('role','status')
 loading.setAttribute('aria-label','Genie is working')
 for(let i=0;i<3;i++)node(loading,'span')
 messages.scrollTop=messages.scrollHeight
 try{
  const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})})
  if(!r.ok)throw Error('Unable to start chat. Check your session.')
  let buffer=''
  for await(const chunk of r.body.pipeThrough(new TextDecoderStream())){
   buffer+=chunk
   const events=buffer.split('\n\n')
   buffer=events.pop()
   for(const e of events)if(e.startsWith('data: ')){display(JSON.parse(e.slice(6)));messages.append(loading)}
  }
  await refresh()
 }catch(e){bubble(e.message)}
 finally{loading.remove();busy=false;$('send').disabled=false;if(matchMedia('(hover:hover)').matches)$('prompt').focus();const last=messages.lastElementChild;messages.scrollTop=last?.className==='cards'?last.offsetTop-messages.offsetTop-100:messages.scrollHeight}
}
$('composer').onsubmit=e=>{e.preventDefault();send($('prompt').value)}
let groupStarted=false
function initGroup(){
 if(!groupStarted){groupStarted=true;setupGroup({$,node,button,request,picture})}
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
