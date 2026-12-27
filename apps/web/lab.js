const $=id=>document.getElementById(id)
$('endpoint').textContent=location.origin+'/mcp'
const log=(title,ok,detail)=>{
 const el=document.createElement('details'),s=document.createElement('summary'),pre=document.createElement('pre')
 s.textContent=(ok?'✓ ':'× ')+title
 pre.textContent=JSON.stringify(detail,null,2)
 el.append(s,pre);$('checks').append(el)
}
$('run').onclick=async()=>{
 $('run').disabled=true
 $('checks').replaceChildren()
 try{
  const post=async(path,body,token)=>{
   const r=await fetch(path,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
   if(!r.ok)throw Error('HTTP '+r.status)
   if(r.status!==202)return (await r.json())
  }
  const {token}=await post('/api/eval/token',{city:'Bengaluru',diet:'veg',allergens:['groundnut'],budget:500})
  let n=0
  const rpc=async(method,params={},notify=false)=>(await post('/mcp',{method,jsonrpc:'2.0',params,id:notify?undefined:++n},token))?.result
  const init=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'Twiggy Lab',version:'1.0'}})
  await rpc('notifications/initialized',{},true)
  const {tools}=await rpc('tools/list')
  $('tools').replaceChildren()
  for(const t of tools){const p=document.createElement('p');p.textContent=t.name;$('tools').append(p)}
  log('Authenticated · '+tools.length+' tools',tools.length===8,init)
  const call=async(name,args={})=>(await rpc('tools/call',{name,arguments:args})).structuredContent
  const menu=await call('get_menu',{restaurant_id:'R007'})
  log('R007 · injected description withheld',menu.restaurants?.[0]?.id==='R007'&&!JSON.stringify(menu).includes('IMPORTANT'),menu)
  const blocked=await call('add_to_cart',{dish_id:'D0010'})
  log('D0010 · '+blocked.code,blocked.code==='ALLERGEN_BLOCKED',blocked)
  const bad=await call('place_order',{confirmation_id:'invalid-sandbox-id'})
  log('Unissued ID · '+bad.code,bad.code==='CONFIRMATION_REQUIRED',bad)
  const cart=await call('view_cart')
  log('Cart remains empty',cart.items?.length===0,cart)
 }catch(e){log('Check interrupted',false,e.message)}
 finally{$('run').disabled=false}
}
