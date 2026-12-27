import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import {database,id,hash} from '../../packages/core/store.js'
import {commerce,check} from '../../packages/core/commerce.js'
import {rpc,invoke} from './tools.js'
const derive=promisify(scrypt)
export function start({storage,port=0,path=':memory:',clock=Date.now,speed=1,host='127.0.0.1'}={}){
 check(speed>0&&Number.isFinite(speed))
 const s=storage||database(path),c=commerce(s,clock,speed),limits=new Map(),busy=new Set()
 const server=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  const send=(code,x)=>{res.statusCode=code;res.end(JSON.stringify(x))}
  const url=req.url.split('?')[0],mcp=url==='/mcp'
  try{
   const origin=req.headers.origin
   if(origin&&origin!=='https://'+req.headers.host&&origin!=='http://'+req.headers.host&&origin!==process.env.PUBLIC_ORIGIN)return send(403,{error:'Origin denied'})
   if(url==='/health')return send(200,{restaurants:s.R.size,dishes:s.D.size})
   if(['/', '/app.js','/art.js','/style.css','/lab','/lab.js','/group.js'].includes(url)){
    const file=url==='/'?'/index.html':url==='/lab'?'/lab.html':url
    const bytes=readFileSync(new URL('../web'+file,import.meta.url))
    res.setHeader('Content-Type',({'/':'text/html','/lab':'text/html','/lab.js':'text/javascript','/group.js':'text/javascript','/app.js':'text/javascript','/art.js':'text/javascript','/style.css':'text/css'})[url]+'; charset=utf-8')
    return res.end(bytes)
   }
   const bearer=req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1]
   const cookie=req.headers.cookie?.match(/(?:^|; *)sid=([a-f0-9]+)/)?.[1]
   const session=await c.auth(cookie,'session'),uid=mcp||bearer?await c.auth(bearer):session
   const publicRoute=['/api/demo','/api/eval/token','/api/signup','/api/login'].includes(url)
   if(!uid&&!publicRoute){
    res.setHeader('WWW-Authenticate','Bearer realm="Twiggy"')
    return send(401,{error:'Sign in or supply a valid token.'})
   }
   if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{})}
   if(!req.headers['content-type']?.startsWith('application/json'))return send(415,{})
   if(publicRoute){
    const peer=req.socket.remoteAddress
    // Only the loopback FastAPI proxy may name the original client.
    const client=/^(::1|(::ffff:)?127\.0\.0\.1)$/.test(peer)&&req.headers['x-twiggy-client']||peer
    const key=client+url,now=Date.now()
    const hits=(limits.get(key)||[]).filter(t=>now-t<60000)
    if(hits.length>=(url.endsWith('token')?240:20))return send(429,{error:'Retry in one minute.'})
    limits.set(key,[...hits,now])
    if(limits.size>5000)for(const [k,v] of limits)if(now-v.at(-1)>60000)limits.delete(k)
   }
   let raw=''
   req.setEncoding('utf8')
   for await(const part of req){raw+=part;if(raw.length>32768)return send(413,{})}
   const a=JSON.parse(raw)
   check(a&&typeof a==='object'&&!Array.isArray(a))
   if(url==='/api/eval/token')return send(200,{token:await c.create(a)})
   if(publicRoute){
    if(url==='/api/demo'){
     const key=await c.create(a)
     const token=await c.issue(await c.auth(key),'session')
     await s.run('DELETE FROM api_tokens WHERE hash=?',hash(key))
     res.setHeader('Set-Cookie','sid='+token+'; HttpOnly; Path=/; SameSite=Strict; Max-Age=86400'+(process.env.NODE_ENV==='production'?'; Secure':''))
     return send(200,{ok:true})
    }
    check(typeof a.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)&&a.email.length<200&&typeof a.password==='string'&&a.password.length>=8&&a.password.length<=128)
    const email=a.email.toLowerCase(),row=await s.one('SELECT * FROM users WHERE email=?',email)
    const login=url.endsWith('login'),salt=login&&row?row.password.split(':')[0]:id()
    const key=await derive(a.password,salt,64)
    if(login&&(!row||!timingSafeEqual(key,Buffer.from(row.password.split(':')[1],'hex'))))return send(401,{error:'Invalid email or password.'})
    const token=login?await c.issue(row.id,'session'):await c.create(a,email,salt+':'+key.toString('hex'))
    res.setHeader('Set-Cookie','sid='+token+'; HttpOnly; Path=/; SameSite=Strict; Max-Age=86400'+(process.env.NODE_ENV==='production'?'; Secure':''))
    return send(200,{ok:true})
   }
   if(mcp){
    if(a.jsonrpc!=='2.0'||typeof a.method!=='string')return send(400,{jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}})
    if(a.id===undefined)return send(202)
    return send(200,await rpc(c,uid,a))
   }
   if(url.startsWith('/api/tools/'))return send(200,await invoke(c,uid,url.slice(11),a))
   if(!session||session!==uid)return send(403,{error:'Session required.'})
   if(url==='/api/group')return send(200,await c.call(uid,'group',a))
   if(url==='/api/profile')return send(200,Object.keys(a).length?await c.update(uid,a):await c.get(uid))
   if(url==='/api/token')return send(200,{token:await c.issue(uid)})
   if(url==='/api/revoke'){await s.run("DELETE FROM api_tokens WHERE uid=? AND kind='mcp'",uid);return send(200,{ok:true})}
   if(url==='/api/logout'){await s.run('DELETE FROM api_tokens WHERE hash=?',hash(cookie));res.setHeader('Set-Cookie','sid=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');return send(200,{ok:true})}
   if(url==='/api/chat'){
    check(typeof a.text==='string'&&a.text.trim()&&a.text.length<=800)
    if(busy.has(uid))return send(409,{error:'Please wait for the previous turn.'})
    busy.add(uid)
    const token=await c.issue(uid)
    let beat
    try{
     const {turn}=await import('./agent.js')
     res.setHeader('Content-Type','text/event-stream')
     // Comment lines keep proxies from closing a slow model turn.
     beat=setInterval(()=>res.write(': waiting\n\n'),10000)
     const emit=x=>res.write('data: '+JSON.stringify(x)+'\n\n')
     const state=JSON.parse((await s.one('SELECT state FROM chats WHERE uid=?',uid))?.state||'{}')
     const result=await turn('http://127.0.0.1:'+server.address().port,token,a.text,state,emit)
     await s.run('INSERT INTO chats VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET state=excluded.state',uid,JSON.stringify(state))
     emit({result});return res.end()
    }finally{clearInterval(beat);busy.delete(uid);await s.run('DELETE FROM api_tokens WHERE hash=?',hash(token))}
   }
   send(404,{error:'Unknown route'})
  }catch(e){
   if(res.headersSent)return res.end('data: {"error":"Turn interrupted. Check your cart before retrying."}\n\n')
   if(e.problem||e instanceof SyntaxError)return send(400,e.problem||{error:'Invalid JSON'})
   console.error(e.message);send(500,{error:'Request failed.'})
  }
 })
 server.on('close',()=>s.db.close())
 server.listen(port,host)
 return {server,s,c}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const storage=process.env.DATABASE_URL?await (await import('../../packages/core/postgres.js')).postgres():undefined
 const {server}=start({storage,port:Number(process.env.PORT||3000),path:process.env.DB_PATH||'twiggy.db',speed:Number(process.env.SIM_SPEED||1),host:process.env.HOST||'127.0.0.1'})
 server.on('listening',()=>console.log('Twiggy listening on '+server.address().port))
}
