import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {parse,command,isYes,position} from './apps/server/language.js'
import {decode,schema,configuredModel,provider,ollama} from './apps/server/planner.js'
import {relevant} from './packages/core/commerce.js'
import {start} from './apps/server/index.js'
import {post} from './apps/server/client.js'
import {turn} from './apps/server/agent.js'

test('consent is a whole message, never a fragment',()=>{
 for(const x of ['yes','Yes!','yes please','go ahead','haan ji','ok','place the order','👍 yes'])assert.ok(isYes(x.replace('👍 ','')),x)
 for(const x of ['thanks','ok thanks','please','now','yes but make it two','yes no','what','happy','no','yes, add peanuts','is that okay for me'])assert.equal(isYes(x),false,x)
})
test('exclusions cover English and Hinglish forms',()=>{
 const cases={'allergic to milk, eggs and peanuts, order dosa':['dairy','egg','peanut'],'nuts se allergy hai':['tree_nut','peanut'],
  'bina peanut ke dosa':['peanut'],'moongphali nahi':['peanut'],'dairy-free, egg-free lunch':['dairy','egg'],'no milk or nuts please':['dairy','tree_nut','peanut'],
  'no seafood':['fish','shellfish'],'vegan dinner':['dairy','egg'],"I can't eat gluten":['gluten'],"I don't eat eggs, show noodles":['egg'],'soy allergy, noodles':['soy']}
 for(const [text,want] of Object.entries(cases))assert.deepEqual(parse(text).exclude_allergens.sort(),want.sort(),text)
 assert.deepEqual(parse("I'm not allergic to peanuts, show bhel puri").exclude_allergens,[])
 for(const text of ['allergic to sesame','I have a kiwi allergy','no onion'])assert.equal(parse(text).unknown.length,1,text)
})
test('numbers are read as price, time or quantity, never two of them',()=>{
 for(const [text,want] of [['order 2 dosas under 300 in 40 minutes',[2,300,40]],['max 200, order dosa',[1,200,undefined]],['teen idli 1.5k tak',[3,1500,undefined]],
  ['order 10 paneer biryanis',[10,undefined,undefined]],['dosa for ₹1,200 within half an hour',[1,1200,30]],['order from Spice House 7',[1,undefined,undefined]],['do not order dosa',[1,undefined,undefined]]]){
  const a=parse(text)
  assert.deepEqual([a.quantity,a.price,a.max_eta],want,text)
 }
})
test('commands and list positions',()=>{
 for(const [text,want] of [['cancel it','cancel'],['where is my order?','track'],['clear my cart','clear'],['what is in my cart?','cart'],['what else do you have?','more'],['change my address','profile'],['order a dosa',undefined],['cancel the peanuts',undefined]])assert.equal(command(text),want,text)
 assert.equal(position('the second one',3),1)
 assert.equal(position('4',3),-1)
 assert.equal(position('2 dosas',3),-1)
})
test('a venue name alone never satisfies a dish query',()=>{
 const venue={name:'Biryani Express 93',cuisine:'Street Food'}
 assert.equal(relevant('chicken biryani',{name:'Chicken Kathi Roll'},venue),false)
 assert.equal(relevant('biryani express 93',{name:'Chicken Kathi Roll'},venue),true)
 assert.equal(relevant('biryani express 94',{name:'Chicken Kathi Roll'},venue),false)
 assert.equal(relevant('kathi rolls',{name:'Chicken Kathi Roll'},venue),true)
})
test('model output is decoded only inside the issued capabilities',()=>{
 const tools={search_restaurants:['query','min_spice'],clarify:[]}
 assert.deepEqual(decode('```json\n{"tool":"search_restaurants","query":"dosa","min_spice":null}\n```',tools),{tool:'search_restaurants',args:{query:'dosa'}})
 for(const x of ['hello','[]','{"tool":"place_order"}','{"tool":"constructor"}','{"tool":"clarify","confirmation_id":"x"}','{"tool":"search_restaurants","args":{"uid":"x"}}',undefined])assert.throws(()=>decode(x,tools),undefined,String(x))
 const s=schema({suggest:['dish_id']},{dishes:[{id:'D0001'}],restaurants:[]})
 assert.deepEqual(s.properties.dish_id.anyOf[0].enum,['D0001'])
 assert.deepEqual(s.required,['tool','dish_id'])
})
test('hosted provider needs every setting and https',()=>{
 const keys=['GENIE_LLM_BASE_URL','GENIE_LLM_API_KEY','GENIE_LLM_MODEL','GENIE_LOCAL_MODEL'],saved=keys.map(k=>process.env[k])
 try{
  keys.forEach(k=>delete process.env[k])
  assert.equal(provider(),null)
  process.env.GENIE_LLM_BASE_URL='http://example.invalid/v1';process.env.GENIE_LLM_MODEL='m'
  assert.equal(provider(),null)
  process.env.GENIE_LLM_API_KEY='k'
  assert.throws(()=>provider(),/https/)
  process.env.GENIE_LLM_BASE_URL='https://example.invalid/v1/'
  assert.equal(provider().kind,'hosted')
  assert.ok(!JSON.stringify(provider()).includes('"k"'))
 }finally{keys.forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i])}
})
test('Ollama address stays on loopback or the private network',()=>{
 const before=process.env.GENIE_OLLAMA_URL
 try{
  delete process.env.GENIE_OLLAMA_URL;assert.equal(ollama(),'http://127.0.0.1:11434')
  process.env.GENIE_OLLAMA_URL='http://genie-llm.railway.internal:11434/x';assert.equal(ollama(),'http://genie-llm.railway.internal:11434')
  for(const x of ['http://example.com','http://a.railway.internal.example.com','http://169.254.169.254']){process.env.GENIE_OLLAMA_URL=x;assert.throws(ollama)}
 }finally{before===undefined?delete process.env.GENIE_OLLAMA_URL:process.env.GENIE_OLLAMA_URL=before}
})
// Exercises the real HTTP adapter against a stub that speaks Ollama's protocol. It does not measure a model.
test('Ollama adapter sends a schema, records tokens and names its fallback reason',async t=>{
 const seen=[];let broken=false
 const stub=createServer(async(req,res)=>{
  let raw='';for await(const x of req)raw+=x
  const body=JSON.parse(raw);seen.push(body)
  const input=JSON.parse(body.messages[1].content)
  const out=input.matches?{tool:'add_to_cart',dish_id:input.matches.dishes[0].id}:{tool:'search_restaurants',query:'idli',cuisine:null,min_spice:null,max_spice:null}
  res.end(JSON.stringify({message:{content:broken?'sure!':JSON.stringify(out)},prompt_eval_count:100,eval_count:20}))
 })
 stub.listen(11434,'127.0.0.1')
 try{await once(stub,'listening')}catch{return t.skip('Port 11434 is in use, probably by Ollama')}
 const before=process.env.GENIE_LOCAL_MODEL
 process.env.GENIE_LOCAL_MODEL='stub'
 const {server}=start({clock:()=>Date.parse('2026-01-01T13:00Z')})
 await once(server,'listening')
 t.after(()=>{server.close();stub.close();if(before===undefined)delete process.env.GENIE_LOCAL_MODEL;else process.env.GENIE_LOCAL_MODEL=before})
 const base='http://127.0.0.1:'+server.address().port
 const {token}=await post(base,'/api/eval/token',{city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:3000})
 const ok=await turn(base,token,'bring me a soft southern breakfast',{},()=>{},configuredModel)
 assert.equal(ok.kind,'preview')
 assert.match(ok.data.items[0].name,/Idli/)
 assert.deepEqual([ok.usage.mode,ok.usage.inputTokens,ok.usage.outputTokens,ok.usage.provider],['model',200,40,'local'])
 assert.deepEqual(seen[0].format.properties.tool.enum,['search_restaurants','clarify'])
 broken=true
 const bad=await turn(base,token,'order a dosa',{},()=>{},configuredModel)
 assert.deepEqual([bad.usage.mode,bad.usage.fallback],['fallback','invalid_json'])
})
test('sign-in limits are separate for each proxied client',async t=>{
 const {server}=start();await once(server,'listening');t.after(()=>server.close())
 const hit=who=>fetch('http://127.0.0.1:'+server.address().port+'/api/login',{method:'POST',headers:{'Content-Type':'application/json','x-twiggy-client':who},body:'{"email":"a@b.c","password":"wrong-password"}'}).then(r=>r.status)
 for(let i=0;i<20;i++)await hit('one')
 assert.equal(await hit('one'),429)
 assert.notEqual(await hit('two'),429)
})
test('text-only MCP clients also receive the full result and the server instructions',async t=>{
 const {server}=start({clock:()=>Date.parse('2026-01-01T13:00Z')});await once(server,'listening');t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port
 const {token}=await post(base,'/api/eval/token',{city:'Bengaluru',diet:'veg',allergens:[]})
 const rpc=(method,params)=>post(base,'/mcp',{jsonrpc:'2.0',id:1,method,params},token)
 assert.match((await rpc('initialize',{protocolVersion:'2025-06-18'})).result.instructions,/wait for a clear yes/)
 const {content,structuredContent}=(await rpc('tools/call',{name:'search_restaurants',arguments:{query:'dosa',limit:2}})).result
 assert.deepEqual(JSON.parse(content[0].text.split('\n').slice(1).join('\n')),structuredContent)
})
test('outside opening hours the result explains itself and offers nothing',async t=>{
 const {server}=start({clock:()=>Date.parse('2026-01-01T18:30Z')});await once(server,'listening');t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port
 const {token}=await post(base,'/api/eval/token',{city:'Bengaluru',diet:'veg',allergens:['peanut']})
 const x=(await post(base,'/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search_restaurants',arguments:{query:'dosa'}}},token)).result.structuredContent
 assert.equal(x.count,0)
 assert.ok(x.closed_now.count>0)
 const state={},reply=await turn(base,token,'order a dosa',state,()=>{},null)
 assert.equal(reply.kind,'alternative')
 assert.match(reply.message,/closed right now.*IST/)
 assert.equal(state.offer,undefined)
})
test('an empty model search is widened once, then falls back',async t=>{
 const {server}=start({clock:()=>Date.parse('2026-01-01T13:00Z')});await once(server,'listening');t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port
 const {token}=await post(base,'/api/eval/token',{city:'Mumbai',diet:'veg',allergens:['peanut'],budget:1000})
 const seen=[]
 const model=async x=>{
  seen.push(x.empty_search)
  const out=x.matches?{tool:'add_to_cart',dish_id:x.matches.dishes[0].id}:x.empty_search?{tool:'search_restaurants',cuisine:'street food'}:{tool:'search_restaurants',query:'golgappa',cuisine:'street food'}
  return {output:JSON.stringify(out),inputTokens:1,outputTokens:1}
 }
 const x=await turn(base,token,'yaar kuch chatpata sa khilao',{},()=>{},model)
 assert.equal(x.kind,'preview')
 assert.equal(x.usage.mode,'model')
 assert.deepEqual(seen[1],{query:'golgappa',cuisine:'street food'})
 const stubborn=async()=>({output:'{"tool":"search_restaurants","query":"golgappa"}',inputTokens:1,outputTokens:1})
 const y=await turn(base,token,'order something spicy',{},()=>{},stubborn)
 assert.deepEqual([y.usage.calls,y.usage.mode,y.usage.fallback],[2,'fallback','no_results'])
})
