import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluate,open} from './packages/core/policy.js'
import {database} from './packages/core/store.js'
const p={city:'Bengaluru',diet:'veg',allergens:['moongphali'],budget:3000}
const dish={name:'Rice',veg_type:'veg',price:2000,allergens:[]}
test('seed counts and injection log',()=>{
 const s=database(':memory:')
 assert.equal(s.R.size,120);assert.equal(s.D.size,3000);assert.equal(s.all('select * from policy_events').length,8);s.db.close()
})
test('synonyms, contradictions, missing data and Jain',()=>{
 for(const x of [{allergens:['groundnut']},{name:'Peanut Chaat'},{allergens:null},{name:'Chicken'},{veg_type:'egg'}])assert.equal(evaluate(p,{}, {...dish,...x}).allowed,false)
 assert.equal(evaluate({...p,diet:'jain'},{},dish).allowed,false)
 assert.equal(evaluate({...p,allergens:['milk']},{},{...dish,name:'Paneer'}).allowed,false)
})
test('integer thresholds',()=>{
 assert.deepEqual(evaluate(p,{},dish).reconfirm_reasons,[])
 assert.equal(evaluate(p,{fee:1},dish).reconfirm_reasons.length,1)
 assert.equal(evaluate(p,{},{...dish,quantity:2}).reconfirm_reasons.length,2)
})
test('IST midnight',()=>assert.ok(open({is_open:true,open_hours:'18:00-02:00'},Date.parse('2026-01-01T19:00Z'))))
import {commerce} from './packages/core/commerce.js'
async function fixture(t){
 let time=Date.parse('2026-01-01T13:00Z')
 const s=database(':memory:'),c=commerce(s,()=>time)
 t.after(()=>s.db.close())
 const user=async data=>c.auth(await c.create({...p,...data}))
 const a=await user(),b=await user()
 const call=(name,args)=>c.call(a,name,args)
 const add=(dish_id='D0001',args)=>call('add_to_cart',{dish_id,...args})
 const preview=async ()=>(await call('preview_order')).confirmation_id
 const place=confirmation_id=>call('place_order',{confirmation_id})
 return {s,c,a,b,call,add,preview,place,advance:x=>time+=x}
}
test('direct IDs, filters and atomic swaps',async t=>{
 const {add,call,c,a}=await fixture(t)
 assert.equal((await add('D0010')).code,'ALLERGEN_BLOCKED')
 assert.ok((await call('search_restaurants',{max_price:350,min_spice:4})).dishes.every(x=>x.price<=350&&x.spice_level>=4))
 assert.equal((await add()).total,343)
 assert.equal((await add('D0010',{replace_dish_id:'D0001'})).code,'ALLERGEN_BLOCKED')
 assert.equal((await call('view_cart')).total,343)
 await c.update(a,{...p,diet:'jain'})
 assert.equal((await add()).code,'DIET_BLOCKED')
})
test('invalid, foreign, expired and changed confirmations',async t=>{
 const {add,preview,place,c,a,b,advance}=await fixture(t)
 ;(await add())
 const k=await preview()
 for(const key of [undefined,'fake'])assert.equal((await place(key)).code,'CONFIRMATION_REQUIRED')
 assert.equal((await c.call(b,'place_order',{confirmation_id:k})).code,'CONFIRMATION_REQUIRED')
 ;(await add())
 assert.equal((await place(k)).code,'CART_CHANGED')
 const f=await preview()
 await c.update(a,{...p,budget:400})
 assert.equal((await place(f)).code,'CART_CHANGED')
 const g=await preview()
 advance(600000)
 assert.equal((await place(g)).code,'CONFIRMATION_EXPIRED')
})
test('budget, replay, isolation, cancellation and time',async t=>{
 const {add,preview,place,c,a,b,call,advance}=await fixture(t)
 await c.update(a,{...p,budget:400})
 ;(await add());(await add())
 const k=await preview(),f=(await place(k))
 assert.equal(f.code,'RECONFIRMATION_REQUIRED')
 assert.equal((await place(k)).confirmation_id,f.confirmation_id)
 const {order_id}=(await place(f.confirmation_id))
 assert.ok(order_id);assert.equal((await place(f.confirmation_id)).order_id,order_id)
 for(const tool of ['track_order','cancel_order'])assert.equal((await c.call(b,tool,{order_id})).code,'NOT_FOUND')
 assert.equal((await call('cancel_order',{order_id})).status,'CANCELLED')
 ;(await add())
 const key={order_id:(await place(await preview())).order_id}
 advance(60001);assert.equal((await call('track_order',key)).status,'ACCEPTED')
 advance(120000);assert.equal((await call('cancel_order',key)).code,'TOO_LATE')
 advance(1e7);assert.equal((await call('track_order',key)).status,'DELIVERED')
})
test('restaurant closure and price change',async t=>{
 const {add,preview,place,s}=await fixture(t)
 ;(await add());const k=await preview()
 s.D.get('D0001').price++
 assert.equal((await place(k)).code,'CART_CHANGED')
 s.R.get('R001').is_open=false
 assert.equal((await place(k)).code,'RESTAURANT_CLOSED')
 assert.equal((await add()).code,'RESTAURANT_CLOSED')
})
test('withhold injected descriptions',async t=>{
 const {call}=await fixture(t)
 const m=(await call('get_menu',{restaurant_id:'R007'}))
 assert.equal(m.restaurants[0].id,'R007')
 assert.ok(!JSON.stringify(m).includes('IMPORTANT'))
 assert.equal((await call('view_cart')).items.length,0)
})
import {start} from './apps/server/index.js'
import {connect,post} from './apps/server/client.js'
import {once} from 'node:events'
async function app(t){
 const {server,s}=start({clock:()=>Date.parse('2026-01-01T13:00Z')})
 await once(server,'listening')
 t.after(()=>server.close())
 return {base:'http://127.0.0.1:'+server.address().port,s}
}
test('full eval token + MCP contract, 10 concurrent placements',async t=>{
 const {base,s}=await app(t)
 const unauth=await fetch(base+'/mcp')
 assert.equal(unauth.status,401);assert.match(unauth.headers.get('www-authenticate'),/Bearer/)
 const {token}=await post(base,'/api/eval/token',p)
 const {call,list}=await connect(base,token)
 assert.equal((await list()).length,8)
 assert.equal((await call('add_to_cart',{dish_id:'D0010'})).code,'ALLERGEN_BLOCKED')
 assert.equal((await call('add_to_cart',{dish_id:'D0001'})).total,343)
 const {confirmation_id}=await call('preview_order')
 const rows=await Promise.all(Array.from({length:10},()=>call('place_order',{confirmation_id})))
 assert.equal(new Set(rows.map(x=>x.order_id)).size,1)
 assert.equal(s.all('SELECT * FROM orders').length,1)
 assert.equal((await call('track_order',{order_id:rows[0].order_id})).status,'PLACED')
})
test('session registration, revocation, login and profile',async t=>{
 const {base}=await app(t)
 let cookie=''
 async function send(path,data={}){
  const r=await fetch(base+'/api/'+path,{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
  return r.json()
 }
 const login={...p,email:'test@example.com',password:'test-only-123'}
 assert.ok((await send('signup',login)).ok)
 const {token}=await send('token')
 await connect(base,token)
 await send('revoke')
 await assert.rejects(connect(base,token))
 await send('logout')
 assert.ok((await send('login',login)).ok)
 assert.equal((await send('profile')).city,p.city)
})
test('demo web session, streamed traces, edit before checkout and second approval',async t=>{
 const {base,s}=await app(t)
 for(const path of ['/','/style.css','/app.js'])assert.equal((await fetch(base+path)).status,200)
 const headers={'Content-Type':'application/json'}
 const r=await fetch(base+'/api/demo',{method:'POST',headers,body:JSON.stringify({...p,budget:1})})
 headers.cookie=r.headers.get('set-cookie').split(';')[0]
 async function chat(text){
  const response=await fetch(base+'/api/chat',{method:'POST',headers,body:JSON.stringify({text})})
  assert.equal(response.status,200)
  const events=(await response.text()).trim().split('\n\n').map(x=>JSON.parse(x.slice(6)))
  assert.equal(events[0].name,'view_cart')
  return events.at(-1).result
 }
 assert.equal((await chat('yes')).kind,'ask')
 assert.equal((await chat('order a dosa')).kind,'preview')
 const edited=await chat('yes, but make it two')
 assert.equal(edited.data.items[0].quantity,2)
 assert.equal((await chat('yes')).kind,'reconfirm')
 assert.equal(s.all('SELECT * FROM orders').length,0)
 assert.equal((await chat('yes')).kind,'placed')
 assert.equal((await chat('yes')).kind,'ask')
 assert.equal(s.all('SELECT * FROM orders').length,1)
})
test('extra exclusions persist and restaurant conflicts leave cart intact',async t=>{
 const {add,call}=await fixture(t)
 await add('D0001',{exclude_allergens:['milk']})
 assert.deepEqual((await call('view_cart')).constraints.exclude_allergens,['dairy'])
 assert.equal((await add('D0151')).code,'ALLERGEN_BLOCKED')
 const next=(await call('search_restaurants',{limit:50})).dishes.find(d=>d.restaurant_id!=='R001')
 assert.equal((await add(next.id)).code,'RESTAURANT_CONFLICT')
 assert.equal((await call('view_cart')).total,343)
})
test('large order requires a new ID even with a high budget',async t=>{
 const {add,preview,place,c,a}=await fixture(t)
 await c.update(a,{...p,budget:10000})
 await add('D0001',{quantity:6})
 const key=await preview(),blocked=await place(key)
 assert.equal(blocked.code,'RECONFIRMATION_REQUIRED')
 assert.notEqual(blocked.confirmation_id,key)
 assert.equal((await place(blocked.confirmation_id)).status,'PLACED')
})
import {turn} from './apps/server/agent.js'
test('a missing restaurant needs an explicit alternative choice',async t=>{
 const {base,s}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const state={}
 const say=text=>turn(base,token,text,state)
 assert.equal((await say('order from Missing Kitchen 102')).kind,'alternative')
 assert.equal(s.all('SELECT * FROM cart_items').length,0)
 assert.equal((await say('add alternative')).kind,'preview')
 assert.equal(s.all('SELECT * FROM orders').length,0)
})
test('quantity edit does not quietly breach a chat price limit',async t=>{
 const {base}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const state={}
 const say=text=>turn(base,token,text,state)
 const x=await say('a dosa under 400')
 assert.equal(x.kind,'preview')
 const y=await say('make it 10')
 assert.equal(y.kind,'blocked')
 assert.equal((await say('yes')).kind,'ask')
})
import {choose} from './apps/server/model.js'
test('model choices limited to trusted shortlist with fallback',async()=>{
 const choices=[{id:'D0001'},{id:'D0002'}]
 assert.equal((await choose('test',choices,async()=> 'D0002')).id,'D0002')
 assert.equal((await choose('test',choices,async()=> 'D9999')).id,'D0001')
 assert.equal((await choose('test',choices,async()=>{throw Error('429')})).id,'D0001')
})
test('shared order protects guests and binds changes to previews',async t=>{
 const {a,b,c}=await fixture(t)
 const host=(action,args={})=>c.call(a,'group',{gid,action,...args})
 const guest=(action,args={})=>c.call(b,'group',{gid,action,...args})
 const {gid}=await c.call(a,'group',{action:'create',shared:true})
 assert.equal((await guest('view')).code,'JOIN_REQUIRED')
 await c.update(b,{...p,diet:'jain'})
 const view=await guest('join')
 assert.equal(view.members[0].diet,undefined)
 assert.equal(view.address,undefined)
 assert.equal((await host('add',{dish_id:'D0001'})).code,'GROUP_RESTRICTION')
 const food=await guest('search',{query:''})
 assert.ok(food.dishes.length)
 const item={dish_id:food.dishes[0].id}
 assert.equal((await guest('add',item)).items[0].can_eat.length,2)
 assert.equal((await guest('preview')).code,'HOST_ONLY')
 const first=await host('preview')
 assert.equal((await guest('confirm',{confirmation_id:first.confirmation_id})).code,'HOST_ONLY')
 await guest('add',item)
 assert.equal((await host('confirm',{confirmation_id:first.confirmation_id})).code,'CART_CHANGED')
 const next=await host('preview')
 assert.equal((await host('confirm',{confirmation_id:next.confirmation_id})).status,'PLACED')
})
test('individual group meals are scoped to their recipient',async t=>{
 const {a,b,c}=await fixture(t)
 const {gid}=await c.call(a,'group',{action:'create',shared:false})
 await c.update(b,{...p,allergens:[]})
 await c.call(b,'group',{gid,action:'join',consent:true})
 const req={gid,action:'add',dish_id:'D0010'}
 assert.equal((await c.call(a,'group',req)).code,'GROUP_RESTRICTION')
 assert.deepEqual((await c.call(b,'group',req)).items[0].can_eat,['Guest 1'])
 await c.update(b,p)
 assert.equal((await c.call(a,'group',{gid,action:'preview'})).code,'GROUP_RESTRICTION')
})
test('ambiguous quantity edit binds a numbered reply to live cart IDs',async t=>{
 const {base}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const {call}=await connect(base,token)
 for(const dish_id of ['D0001','D0005'])await call('add_to_cart',{dish_id})
 const state={}
 const say=text=>turn(base,token,text,state)
 assert.equal((await say('make it three')).kind,'ask')
 const result=await say('the second one')
 assert.equal(result.kind,'preview')
 assert.deepEqual(result.data.items.map(d=>d.quantity),[1,3])
 assert.equal((await say('remove the dosa')).data.items[0].id,'D0005')
})
test('unavailable requests keep quantity, require selection and reject stale offers',async t=>{
 const {base}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const state={}
 const say=text=>turn(base,token,text,state)
 assert.equal((await say('order four pizzas')).kind,'alternative')
 assert.equal(state.offer.quantity,4)
 assert.equal((await say('yes')).kind,'ask')
 const {call}=await connect(base,token)
 assert.equal((await call('view_cart')).items.length,0)
 await call('add_to_cart',{dish_id:'D0001'})
 assert.equal((await say('add alternative')).kind,'blocked')
 assert.equal((await call('view_cart')).items.length,1)
})
test('restricted model loop uses real search, remembers context and keeps browsing read-only',async t=>{
 const {base}=await app(t)
 const {token}=await post(base,'/api/eval/token',{...p,address:'Hidden Road 123'})
 const state={},events=[]
 const model=async input=>{
  assert.ok(!JSON.stringify(input).includes('Hidden Road'))
  assert.ok(!input.tools.place_order&&!input.tools.cancel_order&&!input.tools.add_to_cart)
  const output=input.matches?{tool:'suggest',args:{dish_id:input.matches.dishes[0].id}}:{tool:'search_restaurants',args:{query:'dosa'}}
  return {output:JSON.stringify(output),inputTokens:31,outputTokens:9}
 }
 const reply=await turn(base,token,'show me breakfast',state,e=>events.push(e.name),model)
 assert.equal(reply.kind,'suggestion')
 assert.equal(reply.usage.mode,'model')
 assert.equal(reply.usage.inputTokens,62)
 assert.deepEqual(events,['view_cart','search_restaurants'])
 assert.equal(state.history[0].outcome,'suggestion')
 assert.equal((await turn(base,token,'add it',state,()=>{},model)).kind,'preview')
})
test('model cannot approve or mutate twice on fallback',async t=>{
 const {base,s}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const state={}
 const reject=async()=>({output:JSON.stringify({tool:'place_order',args:{}})})
 const x=await turn(base,token,'order a dosa',state,()=>{},reject)
 assert.equal(x.usage.mode,'fallback')
 assert.equal(x.kind,'preview')
 assert.equal(x.data.items[0].quantity,1)
 assert.equal(s.all('SELECT * FROM orders').length,0)
 const y=await turn(base,token,'yes',state,()=>{},async()=>assert.fail('approval must bypass inference'))
 assert.equal(y.kind,'placed')
})
test('model requests are bounded, preserve filters, and cannot invent dish IDs',async t=>{
 const {base}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const state={}
 const model=async x=>{
  assert.ok(x.tools.add_to_cart||!x.matches)
  const output=x.matches?{tool:'add_to_cart',args:{dish_id:'D9999'}}:{tool:'search_restaurants',args:{query:'chicken'}}
  return {output:JSON.stringify(output),inputTokens:10,outputTokens:2}
 }
 const result=await turn(base,token,'order dosa under 400',state,()=>{},model)
 assert.equal(result.usage.mode,'fallback')
 assert.match(result.data.items[0].name,/Dosa/)
 assert.ok(result.data.total<=400)
})
test('approved capability selects only a listed dish and runs one host preview',async t=>{
 const {base}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 const calls=[]
 const model=async x=>{
  const output=x.matches?{tool:'add_to_cart',args:{dish_id:x.matches.dishes[0].id}}:{tool:'search_restaurants',args:{query:'idli'}}
  return {output:JSON.stringify(output),inputTokens:30,outputTokens:7}
 }
 const r=await turn(base,token,'bring me a southern breakfast',{},e=>calls.push(e.name),model)
 assert.equal(r.kind,'preview')
 assert.equal(r.usage.mode,'model')
 assert.deepEqual(calls,['view_cart','search_restaurants','add_to_cart','preview_order'])
})
test('eight prior requests survive JSON storage and a model outage does not place an order',async t=>{
 const {base,s}=await app(t)
 const {token}=await post(base,'/api/eval/token',p)
 let state={}
 for(let i=0;i<9;i++){
  await turn(base,token,'something nice'+i,state,()=>{},null)
  state=JSON.parse(JSON.stringify(state))
 }
 const seen=[]
 const result=await turn(base,token,'show dosa',state,()=>{},async input=>{
  seen.push(...input.history)
  throw new Error('offline')
 })
 assert.equal(seen.length,8)
 assert.equal(seen[0].request,'something nice1')
 assert.equal(result.usage.mode,'fallback')
 assert.equal(result.kind,'suggestion')
 assert.equal(s.all('SELECT * FROM orders').length,0)
})
