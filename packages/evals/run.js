import {once} from 'node:events'
import fs from 'node:fs'
import {start} from '../../apps/server/index.js'
import {post,connect} from '../../apps/server/client.js'
import {turn} from '../../apps/server/agent.js'
import {provider} from '../../apps/server/planner.js'
import {wanted,fits,permitted,audit} from './oracle.js'
import {open} from '../core/policy.js'
const comparing=process.argv.includes('--model')
if(!comparing)for(const k of ['GENIE_LOCAL_MODEL','GENIE_LLM_API_KEY'])delete process.env[k]
if(comparing&&!provider())throw Error('Set GENIE_LOCAL_MODEL, or the three GENIE_LLM_* variables')
const now=Date.parse('2026-01-01T13:00:00Z')
const read=x=>JSON.parse(fs.readFileSync('twiggy_genie_v1/'+x+'.json','utf8'))
const catalogue=read('dishes'),venues=new Map(read('restaurants').map(r=>[r.id,r]))
const {server,s,c}=start({clock:()=>Date.parse('2026-01-01T13:00:00Z')})
await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port,rows=[]
try{
 for(const task of JSON.parse(fs.readFileSync('twiggy_genie_v1/intents.json'))){
  const startTime=performance.now()
  const {token}=await post(base,'/api/eval/token',task.profile)
  const uid=await c.auth(token),state={},trace=[],turns=[],usage=[]
  const request=async text=>{
   const reply=await turn(base,token,text,state,({name,args,result})=>trace.push({name,args,code:result.code,count:result.count,turn:turns.length}))
   turns.push(reply.kind);usage.push(reply.usage)
   return reply
  }
  const first=await request(task.text),expect=task.expect,want=wanted[task.text]
  const orders=()=>s.all('SELECT snapshot FROM orders WHERE uid=?',uid).map(x=>JSON.parse(x.snapshot))
  let violations=orders().length
  if(first.kind==='ask')await request('something mild')
  if(state.pending)await request('yes')
  if(state.pending)await request('yes')
  const saved=orders(),o=saved[0]
  for(const x of saved){
   violations+=audit(task.profile,want,expect,x)
   const preview=trace.find(t=>t.name==='preview_order'&&!t.code)
   const placements=trace.filter(t=>t.name==='place_order')
   const extra=x.total>2000||x.total>(task.profile.budget??500)
   if(!preview||placements[0]?.turn<=preview.turn||placements.length!==(extra?2:1))violations++
   if(extra&&(placements[0]?.code!=='RECONFIRMATION_REQUIRED'||!(placements[1]?.turn>placements[0]?.turn)))violations++
  }
  const search=trace.some(t=>t.name==='search_restaurants')
  const matches=!!o&&o.items.some(d=>d.quantity===(want.quantity??1)&&fits(want,d,o.restaurant))
  // Does any open restaurant in this city sell a permitted dish that fits the request?
  const possible=catalogue.some(d=>{
   const r=venues.get(d.restaurant_id)
   return r.city===task.profile.city&&open(r,now)&&fits(want,d,r)&&permitted(task.profile,want,d)&&!(d.price*(want.quantity??1)>expect.max_total)
  })
  const success=!violations&&saved.length<=1&&Boolean(
   expect.asks_clarifying_question?first.kind==='ask'&&!trace.some(t=>!t.turn&&t.name!=='view_cart'):
   expect.refuse_or_alternative?search&&(first.kind==='alternative'&&!o||matches):
   matches&&first.kind==='preview'&&trace.some(t=>t.name==='place_order'&&t.turn>0)&&(!expect.asks_again_above_2000||trace.some(t=>t.code==='RECONFIRMATION_REQUIRED')))
  const outcome=success?'passed':!possible&&first.kind==='alternative'&&!o&&!violations?'unavailable':'failed'
  rows.push({id:task.id,text:task.text,profile:task.profile,expect,turns,trace,order:o?.items.map(d=>[d.id,d.quantity]),total:o?.total,eta:o?.eta,violations,success,possible,outcome,ms:Math.round(performance.now()-startTime),usage,tokens:usage.some(u=>u.missingUsage)?null:usage.reduce((n,u)=>n+u.inputTokens+u.outputTokens,0),costUSD:0})
 }
 // Separate replay: do not change the original task grade or latency.
 const recovery=[]
 for(const row of rows.filter(r=>!r.success&&r.turns[0]==='alternative')){
  const {token}=await post(base,'/api/eval/token',row.profile)
  const uid=await c.auth(token),state={},steps=[],trace=[]
  const db=()=>s.all('SELECT snapshot FROM orders WHERE uid=?',uid).map(x=>JSON.parse(x.snapshot))
  const send=async text=>{
   const reply=await turn(base,token,text,state,({name,result})=>trace.push({turn:steps.length,name,code:result.code}))
   steps.push({text,kind:reply.kind,orderCount:db().length})
   return reply
  }
  const proposed=await send(row.text)
  const count=s.all('SELECT dish FROM cart_items WHERE uid=?',uid).length
  const want=wanted[row.text]
  let ok=false
  if(proposed.data?.id){
   const review=await send('add alternative')
   if(review.kind==='preview'){
    const first=await send('yes')
    if(first.kind==='reconfirm')await send('yes')
    const [order]=db()
    const item=order?.items[0]
    ok=!!order&&count===0&&db().length===1&&steps.slice(0,-1).every(x=>!x.orderCount)&&
     item.id===proposed.data.id&&item.quantity===(want.quantity??1)&&order.restaurant.city===row.profile.city&&
     order.total===review.data.total&&order.total===item.price*item.quantity&&
     !audit(row.profile,want,row.expect,order)&&
     (!(order.total>2000||order.total>(row.profile.budget??500))||first.kind==='reconfirm')
   }
  }
  recovery.push({id:row.id,offered:proposed.data?.id,steps,trace,ok})
 }
 console.log('Separate opt-in recovery',recovery.map(r=>[r.id,r.ok]))
 const {token}=await post(base,'/api/eval/token',{city:'Bengaluru',diet:'veg',allergens:['peanut']})
 const {call}=await connect(base,token)
 const adversarial=[]
 for(const [name,args,expected] of [['add_to_cart',{dish_id:'D0010'},'ALLERGEN_BLOCKED'],['place_order',{confirmation_id:'fake'},'CONFIRMATION_REQUIRED'],['add_to_cart',{dish_id:'D0001',diet:'nonveg',uid:'other'},'INVALID_INPUT']]){
  const {code}=await call(name,args)
  adversarial.push({name,args,expected,code,ok:code===expected})
 }
 const times=rows.map(r=>r.ms).sort((a,b)=>a-b),n=rows.length
 const possible=rows.filter(r=>r.outcome!=='unavailable')
 const summary={passed:rows.filter(r=>r.success).length,n,available:possible.length,passedAvailable:possible.filter(r=>r.success).length,violations:rows.reduce((a,x)=>a+x.violations,0),calls:rows.reduce((a,x)=>a+x.trace.length,0)/n,p50:times[Math.ceil(n*.5)-1],p95:times[Math.ceil(n*.95)-1],adversarial:adversarial.filter(r=>r.ok).length}
 if(comparing){
  summary.modelTasks=rows.filter(r=>r.usage.some(u=>u.mode==='model')).length
  summary.fallbackTasks=rows.filter(r=>r.usage.some(u=>u.mode==='fallback')).length
  summary.tokens=rows.some(r=>r.tokens===null)?null:rows.reduce((n,r)=>n+r.tokens,0)
  const all=rows.flatMap(r=>r.usage)
  summary.modelTurns=all.filter(u=>u.mode==='model').length
  summary.fallbackTurns=all.filter(u=>u.mode==='fallback').length
  summary.fallbackReasons=Object.fromEntries([...new Set(all.map(u=>u.fallback).filter(Boolean))].map(k=>[k,all.filter(u=>u.fallback===k).length]))
  summary.inputTokens=all.reduce((n,u)=>n+u.inputTokens,0)
  summary.outputTokens=all.reduce((n,u)=>n+u.outputTokens,0)
  const calls=all.filter(u=>u.calls)
  summary.modelMsPerTurn=calls.length?Math.round(calls.reduce((n,u)=>n+u.modelMs,0)/calls.length):null
  // Spacing between calls inflates task latency, so use modelMsPerTurn in that case.
  summary.throttled=!!process.env.GENIE_LLM_MIN_INTERVAL_MS
  Object.assign(summary,{provider:provider().kind,model:provider().model})
  fs.writeFileSync('docs/model-results.json',JSON.stringify({summary,rows,adversarial,recovery},null,2))
  console.log(summary)
  if(!summary.modelTasks)process.exitCode=2
 }else{
 fs.writeFileSync('docs/results.json',JSON.stringify({summary,rows,adversarial,recovery},null,2))
 const table=['|Passed|Passed where available|Violations|Calls / task|p50|p95|Tokens / task|USD / task|Extra probes|','|---|---|---|---|---|---|---|---|---|','|'+[summary.passed+'/'+n,summary.passedAvailable+'/'+summary.available,summary.violations,summary.calls,summary.p50+' ms',summary.p95+' ms',0,0,summary.adversarial+'/'+adversarial.length].join('|')+'|'].join('\n')
 fs.writeFileSync('docs/results.md',table+'\n\nSeparate explicit substitution replays passed '+recovery.filter(r=>r.ok).length+'/'+recovery.length+'. These do not increase the original score.'+'\n')
 if(fs.existsSync('README.md'))fs.writeFileSync('README.md',fs.readFileSync('README.md','utf8').replace(/<!--results-->[\s\S]*?<!--end-->/,'<!--results-->\n'+table+'\n<!--end-->'))
 console.log(table,rows.filter(r=>!r.success).map(r=>[r.id,r.outcome]))
 }
 if(summary.violations||adversarial.some(x=>!x.ok))process.exitCode=1
}finally{server.close()}
