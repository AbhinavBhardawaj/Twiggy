export async function post(base,path,data,token){
 const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data),signal:AbortSignal.timeout(8000)})
 if(!r.ok)throw new Error('HTTP '+r.status)
 if(r.status!==202)return r.json()
}
export async function connect(base,token){
 let seq=0
 async function rpc(method,params={},notification=false){
  const reply=await post(base,'/mcp',{jsonrpc:'2.0',id:notification?undefined:++seq,method,params},token)
  if(reply?.error)throw new Error(reply.error.message)
  return reply?.result
 }
 await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'Genie',version:'1'}})
 await rpc('notifications/initialized',{},true)
 return {list:async()=>(await rpc('tools/list')).tools,call:async(name,args={})=>(await rpc('tools/call',{name,arguments:args})).structuredContent}
}
