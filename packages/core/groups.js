import {id} from './store.js'
import {evaluate} from './policy.js'
import {fail,check} from './commerce.js'

// Only the session route calls this service. Group IDs are opaque invite links.
export async function group(s,actor,a,execute,now){
 const {run,one,all}=s
 const gid=a.action==='create'?id():a.gid
 check(typeof gid==='string'&&/^[a-f0-9]{48}$/.test(gid))
 if(a.action==='create'){
  await run('INSERT INTO parties VALUES(?,?,?,?)',gid,actor,+(a.shared===true),now)
  await run('INSERT INTO carts VALUES(?,0,?)',gid,'{}')
 }
 const party=await one('SELECT * FROM parties WHERE gid=?'+(s.pg?' FOR UPDATE':''),gid)
 if(!party||now-party.created>86400000)fail('NOT_FOUND','Group expired or unavailable.')
 const host=actor===party.host
 const profile=async uid=>JSON.parse((await one('SELECT data FROM profiles WHERE uid=?',uid)).data)
 const owner=await profile(party.host)
 if(['join','create'].includes(a.action)){
  if((await profile(actor)).city!==owner.city)fail('CITY_MISMATCH','Group members must be in the same city.')
  const member=await one('SELECT * FROM guests WHERE gid=? AND uid=?',gid,actor)
  if(!member){
   const n=Number((await one('SELECT COUNT(*) AS n FROM guests WHERE gid=?',gid)).n)
   check(n<12)
   await run('INSERT INTO guests VALUES(?,?,?,?)',gid,actor,host?'Host':'Guest '+n,+(a.consent===true))
   await run('UPDATE carts SET version=version+1 WHERE uid=?',gid)
  }
 }
 const people=await all('SELECT g.*,p.data FROM guests g JOIN profiles p ON g.uid=p.uid WHERE g.gid=? ORDER BY g.label'+(s.pg?' FOR SHARE OF p':''),gid)
 const me=people.find(x=>x.uid===actor)
 if(!me)fail('JOIN_REQUIRED','Join before viewing the group.')
 const diners=people.map(x=>({label:x.label,p:JSON.parse(x.data),consent:x.consent}))
 const shared=!!party.shared
 const meta={gid,host,shared,me:me.label,members:diners.map(x=>({label:x.label,...(x.consent?{diet:x.p.diet,allergens:x.p.allergens}:{})}))}
 const context={owner:diners.find(x=>x.label==='Host').p,diners,shared,actor:me.label,host}
 const actions={create:'view_cart',join:'view_cart',view:'view_cart',search:'search_restaurants',add:'add_to_cart',remove:'add_to_cart',preview:'preview_order',confirm:'place_order',track:'track_order',cancel:'cancel_order'}
 check(Object.hasOwn(actions,a.action))
 if(['preview','confirm','cancel'].includes(a.action)&&!host)fail('HOST_ONLY','Only the host can approve or cancel.')
 const args={}
 if(a.action==='search'){
  check(typeof a.query==='string'&&a.query.length<=80)
  args.query=a.query;args.limit=12
  args.restaurant_id=(await one('SELECT dish FROM cart_items WHERE uid=? LIMIT 1',gid))?.dish
  args.restaurant_id=s.D.get(args.restaurant_id)?.restaurant_id
 }
 if(['add','remove'].includes(a.action)){
  check(typeof a.dish_id==='string')
  args.dish_id=a.dish_id
  if(a.action==='remove'){args.mode='set';args.quantity=0}
 }
 if(a.action==='confirm'){check(typeof a.confirmation_id==='string');args.confirmation_id=a.confirmation_id}
 if(['track','cancel'].includes(a.action)){check(typeof a.order_id==='string');args.order_id=a.order_id}
 const x=await execute(gid,actions[a.action],args,context)
 const annotate=d=>({...d,for:x.constraints?.targets?.[d.id],can_eat:diners.filter(m=>evaluate(m.p,{},d).allowed).map(m=>m.label)})
 if(x.code)return x
 const result={...meta,total:x.total,eta:x.eta,restaurant:x.restaurant,allowed:x.allowed,items:x.items?.map(annotate),dishes:x.dishes?.map(annotate),order_id:x.order_id,status:x.status,version:x.version}
 if(host)Object.assign(result,{confirmation_id:x.confirmation_id,address:x.profile?.address,reconfirm_reasons:x.reconfirm_reasons})
 return result
}
