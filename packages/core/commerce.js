import {evaluate,eta,open,cities,diets,status,suspect,allergens} from './policy.js'
import {group} from './groups.js'
import {id,hash} from './store.js'
export function fail(code,message,details={},next_action='Check inputs and try again'){
 throw Object.assign(new Error(message),{problem:{code,message,details,next_action}})
}
export function check(ok){if(!ok)fail('INVALID_INPUT','Check required fields, types and allowed values.')}
const validList=a=>Array.isArray(a)&&a.length<=32&&a.every(x=>typeof x==='string'&&x.trim()&&x.length<=50)
export function profile({city,diet,allergens:avoid=[],budget=500,address,coords}){
 check(Object.hasOwn(cities,city)&&Object.hasOwn(diets,diet)&&validList(avoid)&&Number.isInteger(budget)&&budget>0&&budget<=1000000)
 if(coords!==undefined)check(Array.isArray(coords)&&coords.length===2&&coords.every((v,i)=>Number.isFinite(v)&&Math.abs(v-cities[city][i])<1))
 if(address!==undefined)check(typeof address==='string'&&address.trim()&&address.length<=240)
 return {city,diet,allergens:allergens(avoid),budget,address:address||city+' centre',coords:coords||cities[city]}
}
// A dish or cuisine must match by itself. A venue name counts only when the query names the venue,
// so "chicken biryani" never returns a kathi roll merely because Biryani Express sells it.
export function relevant(query,d,r){
 const words=query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
 const dish=(d.name+' '+r.cuisine).toLowerCase()
 const has=(text,w)=>text.includes(w)||w.length>3&&w.endsWith('s')&&text.includes(w.slice(0,-1))
 if(words.every(w=>has(dish,w)))return true
 const venue=r.name.toLowerCase().split(' ')
 if(!venue.slice(0,2).every(w=>words.includes(w)))return false
 return words.filter(w=>!venue.includes(w)).every(w=>!/^\d+$/.test(w)&&has(dish,w))
}
export function commerce(s,clock=Date.now,speed=1){
 const {one,run,all,D,R,transaction}=s
 const issue=async (uid,kind='mcp')=>{
  const token=id()
  await run('INSERT INTO api_tokens VALUES(?,?,?,?)',hash(token),uid,kind,clock()+(kind==='session'?86400000:2592000000))
  return token
 }
 const auth=async (token,kind='mcp')=>(await one('SELECT uid FROM api_tokens WHERE hash=? AND kind=? AND expires>?',hash(token||''),kind,clock()))?.uid
 async function create(data,email=null,password=null){
  const p=profile(data),uid=id()
  return transaction(async ()=>{
   if(email&&await one('SELECT id FROM users WHERE email=?',email))fail('ACCOUNT_EXISTS','Please sign in.')
   await run('INSERT INTO users VALUES(?,?,?,?)',uid,email,password,Number(!email))
   await run('INSERT INTO profiles VALUES(?,?)',uid,JSON.stringify(p))
   await run('INSERT INTO carts VALUES(?,0,?)',uid,'{}')
   return issue(uid,email?'session':'mcp')
  })
 }
 const get=async uid=>JSON.parse((await one('SELECT data FROM profiles WHERE uid=?',uid)).data)
 async function update(uid,data){
  const p=profile(data)
  await transaction(async ()=>{
   await run('UPDATE profiles SET data=? WHERE uid=?',JSON.stringify(p),uid)
   await run('UPDATE carts SET version=version+1 WHERE uid=?',uid)
   await run('DELETE FROM chats WHERE uid=?',uid)
  })
  return p
 }
 async function execute(uid,name,a={},party=null){
  if(s.pg)await one('SELECT uid FROM profiles WHERE uid=? FOR UPDATE',uid)
  const now=clock(),p=party?.owner??await get(uid),{version,constraints_json}=await one('SELECT * FROM carts WHERE uid=?',uid)
  const c=JSON.parse(constraints_json)
  const items=(await all('SELECT * FROM cart_items WHERE uid=? ORDER BY dish',uid)).map(x=>({...D.get(x.dish),quantity:x.quantity}))
  const restaurant=r=>({id:r.id,name:suspect(r.name)?'[withheld]':r.name,cuisine:suspect(r.cuisine)?'[withheld]':r.cuisine,city:r.city,rating:r.rating,is_open:open(r,now),open_hours:r.open_hours})
  const findR=k=>R.get(k)??fail('NOT_FOUND','Unknown restaurant.')
  function eligible(d,recipient){
   const diners=party.shared?party.diners:party.diners.filter(m=>m.label===recipient)
   return diners.length>0&&diners.every(m=>m.p.city===p.city&&evaluate(m.p,c,d).allowed)
  }
  function snapshot(enforce=true){
   if(!items.length&&enforce)fail('EMPTY_CART','Add a dish first.')
   const r=items.length?findR(items[0].restaurant_id):null
   const policy=evaluate(party?{...p,diet:'nonveg',allergens:[]}:p,c,items)
   if(party){
    policy.party_digest=hash(JSON.stringify(party.diners))
    if(items.some(d=>!eligible(d,c.targets?.[d.id]))){
     policy.allowed=false
     policy.violations.push({code:'GROUP_RESTRICTION'})
    }
   }
   if(enforce&&!policy.allowed)fail(policy.violations[0].code,'This conflicts with your restrictions.',policy.violations,'Choose another dish.')
   if(enforce&&items.some(x=>x.restaurant_id!==r.id))fail('RESTAURANT_CONFLICT','Use one restaurant.',{},'Remove the existing items first.')
   if(enforce&&policy.total>c.max_total)fail('TOTAL_LIMIT','The edit exceeds your stated limit.',{max_total:c.max_total},'Reduce quantity or choose a cheaper dish.')
   if(enforce&&eta(p,r,items)>c.max_eta)fail('ETA_LIMIT','The delivery time exceeds your stated limit.',{max_eta:c.max_eta},'Choose a faster dish.')
   if(enforce&&p.city!==r.city)fail('CITY_MISMATCH','Choose a local restaurant.')
   if(enforce&&!open(r,now))fail('RESTAURANT_CLOSED','Restaurant closed.',{},'Search for open restaurants.')
   return {version,items,restaurant:r?restaurant(r):null,fee:0,...policy,eta:r?eta(p,r,items):0,profile:p,constraints:c,untrusted:true}
  }
  async function save(){
   await run('DELETE FROM cart_items WHERE uid=?',uid)
   for(const x of items)await run('INSERT INTO cart_items VALUES(?,?,?)',uid,x.id,x.quantity)
   await run('UPDATE carts SET version=version+1,constraints_json=? WHERE uid=?',JSON.stringify(c),uid)
   return {...snapshot(false),version:version+1}
  }
  const tighten=()=>{
   for(const k of ['max_total','max_eta'])if(a[k]!=null)c[k]=Math.min(c[k]??Infinity,a[k])
   c.exclude_allergens=allergens([...(c.exclude_allergens||[]),...(a.exclude_allergens||[])])
   if(a.diet&&(!c.diet||['jain','veg','eggetarian','nonveg'].indexOf(a.diet)<['jain','veg','eggetarian','nonveg'].indexOf(c.diet)))c.diet=a.diet
  }
  if(name==='view_cart'){
   const last=await one('SELECT id,snapshot FROM orders WHERE uid=? AND cancelled=0 ORDER BY created DESC LIMIT 1',uid)
   const usual=last?JSON.parse(last.snapshot).items[0]:null
   const current=usual&&D.get(usual.id)
   const safe=current&&evaluate(p,c,current).allowed&&findR(current.restaurant_id).city===p.city&&open(findR(current.restaurant_id),now)&&!(current.price>c.max_total)&&!(eta(p,findR(current.restaurant_id),[current])>c.max_eta)
   return {...snapshot(false),last_order_id:last?.id,usual:safe?{id:current.id,name:current.name,price:current.price}:null}
  }
  if(name==='search_restaurants'||name==='get_menu'){
   tighten()
   const menu=name==='get_menu'?findR(a.restaurant_id):null
   const rows=[],restaurants=new Map(),hidden={}
   let closed=0,opens
   for(const d of D.values()){
    const r=R.get(d.restaurant_id)
    if((menu&&r!==menu)||r.city!==p.city||(a.city&&r.city!==a.city)||(a.restaurant_id&&r.id!==a.restaurant_id))continue
    if(a.cuisine&&!r.cuisine.toLowerCase().includes(a.cuisine.toLowerCase())||r.rating<a.min_rating||a.veg&&d.veg_type!=='veg'||d.price>a.max_price||d.price<a.min_price||d.spice_level<a.min_spice||d.spice_level>a.max_spice||a.spice_level!=null&&d.spice_level!==a.spice_level)continue
    if(a.query&&!relevant(a.query,d,r))continue
    const minutes=eta(p,r,[d])
    if(minutes>c.max_eta||d.price>c.max_total)continue
    const ev=party?{allowed:eligible(d,party.actor),violations:[]}:evaluate(p,c,d)
    // Safe matches at closed kitchens are counted, never offered.
    if((a.open_now??!menu)&&!open(r,now)){if(ev.allowed&&r.is_open&&!suspect(d.name+r.name)){closed++;opens??={dish:d.name,restaurant:r.name,open_hours:r.open_hours}}continue}
    if(!ev.allowed){for(const v of ev.violations)hidden[v.code]=(hidden[v.code]||0)+1;continue}
    rows.push({...d,eta:minutes})
   }
   if(Object.keys(hidden).length)await run('INSERT INTO policy_events VALUES(?,?,?,?)',uid,'SEARCH_FILTER',JSON.stringify(hidden),now)
   rows.sort((x,y)=>a.sort==='price'?x.price-y.price:y.rating-x.rating||x.eta-y.eta)
   const offset=a.offset??0,limit=a.limit??12,dishes=rows.slice(offset,offset+limit)
   if(menu&&menu.city===p.city)restaurants.set(menu.id,restaurant(menu))
   for(const d of dishes)restaurants.set(d.restaurant_id,restaurant(R.get(d.restaurant_id)))
   return {restaurants:[...restaurants.values()],dishes,hidden,...(!rows.length&&closed?{closed_now:{count:closed,example:opens,note:'These match but are outside opening hours (IST). They cannot be ordered yet.'}}:{}),count:rows.length,next_offset:offset+limit<rows.length?offset+limit:null,untrusted:true}
  }
  if(name==='add_to_cart'){
   const d=D.get(a.dish_id)??fail('NOT_FOUND','Unknown dish.')
   const qty=a.quantity??1
   check(Number.isInteger(qty)&&qty>=0&&qty<=99&&(qty||a.mode==='set'))
   if(a.replace_dish_id){
    const i=items.findIndex(x=>x.id===a.replace_dish_id)
    check(i>=0&&qty>0)
    items.splice(i,1)
   }
   const i=items.findIndex(x=>x.id===d.id)
   if(party){
    c.targets??={}
    const assigned=c.targets[d.id]
    if(assigned&&assigned!==party.actor&&!(party.host&&!qty))fail('ITEM_OWNED','Another member added that dish. Choose another variant.')
    if(qty)c.targets[d.id]=party.actor
    else delete c.targets[d.id]
   }
   if(!qty){check(i>=0);items.splice(i,1);if(!items.length)for(const key of Object.keys(c))delete c[key];return save()}
   tighten()
   const quantity=qty+(a.mode==='set'?0:items[i]?.quantity||0)
   check(quantity<=99)
   if(i>=0)items.splice(i,1)
   items.push({...d,quantity})
   snapshot()
   return save()
  }
  async function confirm(cart,second=false){
   const key=id()
   await run('INSERT INTO confirmations VALUES(?,?,?,?,?,?,NULL,NULL)',key,uid,version,hash(JSON.stringify(cart)),now+600000,+second)
   return key
  }
  if(name==='preview_order'){
   const cart=snapshot()
   return {...cart,confirmation_id:await confirm(cart),expires:now+600000}
  }
  async function track(key,cancel=false){
   const row=await one('SELECT * FROM orders WHERE uid=? AND id=?',uid,key)
   if(!row)fail('NOT_FOUND','Order not found.')
   const order={...JSON.parse(row.snapshot),order_id:key,created:row.created,cancelled:!!row.cancelled}
   let state=status(order,now,speed)
   if(cancel&&!order.cancelled){
    if(!['PLACED','ACCEPTED'].includes(state))fail('TOO_LATE','Preparation has already started.')
    await run('UPDATE orders SET cancelled=1 WHERE uid=? AND id=?',uid,key)
    order.cancelled=true;state='CANCELLED'
   }
   await run('INSERT INTO order_events VALUES(?,?,?) ON CONFLICT DO NOTHING',key,state,now)
   return {...order,status:state}
  }
  if(name==='track_order'||name==='cancel_order')return track(a.order_id,name==='cancel_order')
  if(name==='place_order'){
   const key=a.confirmation_id
   const f=key&&await one('SELECT * FROM confirmations WHERE id=? AND uid=?'+(s.pg?' FOR UPDATE':''),key,uid)
   if(!f)fail('CONFIRMATION_REQUIRED','Preview and ask for approval.',{},'Call preview_order.')
   if(f.order_id)return track(f.order_id)
   if(now>=f.expires)fail('CONFIRMATION_EXPIRED','Preview expired.',{},'Preview again.')
   if(version!==f.version)fail('CART_CHANGED','Cart or profile changed.',{},'Preview again.')
   const cart=snapshot()
   if(hash(JSON.stringify(cart))!==f.digest)fail('CART_CHANGED','Order details changed.',{},'Preview again.')
   if(cart.reconfirm_reasons.length&&!f.second){
    const confirmation_id=f.successor||await confirm(cart,true)
    await run('UPDATE confirmations SET successor=? WHERE id=?',confirmation_id,key)
    return {code:'RECONFIRMATION_REQUIRED',message:cart.reconfirm_reasons.join(', '),details:{confirmation_id,total:cart.total},confirmation_id,next_action:'Ask again. Only after fresh approval use this new ID.'}
   }
   const order=id()
   await run('INSERT INTO orders VALUES(?,?,?,?,0)',order,uid,now,JSON.stringify(cart))
   for(const x of items)await run('INSERT INTO order_items VALUES(?,?,?,?)',order,x.id,x.price,x.quantity)
   await run('UPDATE confirmations SET order_id=? WHERE id=?',order,key)
   items.length=0
   for(const k of Object.keys(c))delete c[k]
   await save()
   return track(order)
  }
  fail('UNKNOWN_TOOL','Check tools/list.')
 }
 async function call(uid,name,a){
  try{
   const result=await transaction(()=>name==='group'?group(s,uid,a,execute,clock()):execute(uid,name,a))
   if(result.code)await run('INSERT INTO policy_events VALUES(?,?,?,?)',uid,result.code,'{}',clock())
   return result
  }catch(e){
   if(!e.problem)throw e
   await run('INSERT INTO policy_events VALUES(?,?,?,?)',uid,e.problem.code,JSON.stringify(e.problem.details),clock())
   return e.problem
  }
 }
 return {create,issue,auth,get,update,call}
}
