import pg from 'pg'
import {readFileSync} from 'node:fs'
import {AsyncLocalStorage} from 'node:async_hooks'
import {suspect} from './policy.js'
export async function postgres(){
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10,connectionTimeoutMillis:8000})
 const scope=new AsyncLocalStorage()
 pg.types.setTypeParser(20,Number)
 async function run(sql,...args){
  let i=0
  return (scope.getStore()||pool).query(sql.replaceAll('?',()=>'$'+(++i)),args)
 }
 const all=async (...args)=>(await run(...args)).rows
 const one=async (...args)=>(await all(...args))[0]
 async function transaction(fn){
  const client=await pool.connect()
  try{
   await client.query('BEGIN')
   const value=await scope.run(client,fn)
   await client.query('COMMIT')
   return value
  }catch(e){await client.query('ROLLBACK');throw e}
  finally{client.release()}
 }
 async function seed(table){
  if(!await one('SELECT 1 FROM '+table+' LIMIT 1')){
   const data=JSON.parse(readFileSync('twiggy_genie_v1/'+table+'.json','utf8'))
   await run('INSERT INTO '+table+' SELECT x->>\'id\',x::text FROM json_array_elements(?::json) AS x',JSON.stringify(data))
   for(const x of data)if(suspect(JSON.stringify(x)))await run('INSERT INTO policy_events VALUES(?,?,?,?)',null,'WITHHELD',x.id,Date.now())
  }
  return new Map((await all('SELECT * FROM '+table)).map(x=>[x.id,JSON.parse(x.data)]))
 }
 return transaction(async()=>{
  await run('SELECT pg_advisory_xact_lock(327102)')
  await run(readFileSync(new URL('./001.sql',import.meta.url),'utf8'))
  return {pg:true,run,one,all,transaction,db:{close:()=>pool.end()},R:await seed('restaurants'),D:await seed('dishes')}
 })
}
