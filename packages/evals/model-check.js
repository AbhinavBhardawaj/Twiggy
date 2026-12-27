// Proves that real inference happened. Exits nonzero if every turn fell back to rules.
import {once} from 'node:events'
import {start} from '../../apps/server/index.js'
import {post} from '../../apps/server/client.js'
import {turn} from '../../apps/server/agent.js'
import {configuredModel,provider} from '../../apps/server/planner.js'
const p=provider()
if(!p){console.error('No model configured. Set GENIE_LOCAL_MODEL, or GENIE_LLM_BASE_URL, GENIE_LLM_API_KEY and GENIE_LLM_MODEL.');process.exit(2)}
console.log('Provider '+p.kind+', model '+p.model+', timeout '+p.timeout+' ms')
const {server}=start({clock:()=>Date.parse('2026-01-01T13:00Z')})
await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port
let real=0
try{
 for(const text of ['show me something spicy','kuch meetha khilao','order a south indian breakfast','I am bored of rice, suggest something different','order a masala dosa under 400']){
  const {token}=await post(base,'/api/eval/token',{city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:1000})
  const x=await turn(base,token,text,{},()=>{},configuredModel),u=x.usage
  if(u.mode==='model')real++
  console.log((u.mode==='model'?'MODEL    ':'FALLBACK ')+(u.fallback||'').padEnd(18)+String(u.modelMs).padStart(6)+' ms '+String(u.inputTokens).padStart(5)+' in '+String(u.outputTokens).padStart(4)+' out | '+text+' => '+x.kind+': '+(x.data?.name||x.data?.items?.map(d=>d.name).join(', ')||''))
 }
}finally{server.close()}
console.log(real?real+'/5 turns used genuine model inference.':'No turn used the model. See the fallback reason above.')
process.exitCode=real?0:1
