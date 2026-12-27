import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {suspect} from './policy.js'
export const id=()=>randomBytes(24).toString('hex'), hash=s=>createHash('sha256').update(s).digest('hex')
export function database(path){
 const db=new DatabaseSync(path)
 db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
 db.exec(readFileSync(new URL('./001.sql',import.meta.url),'utf8'))
 const run=(sql,...a)=>db.prepare(sql).run(...a),one=(sql,...a)=>db.prepare(sql).get(...a),all=(sql,...a)=>db.prepare(sql).all(...a)
 function transaction(fn){
  db.exec('BEGIN IMMEDIATE')
  try{const result=fn();db.exec('COMMIT');return result}
  catch(e){db.exec('ROLLBACK');throw e}
 }
 function seed(table){
  if(!one('SELECT 1 FROM '+table)){
   const insert=db.prepare('INSERT INTO '+table+' VALUES(?,?)')
   for(const x of JSON.parse(readFileSync('twiggy_genie_v1/'+table+'.json','utf8'))){
    if(suspect(JSON.stringify(x)))run('INSERT INTO policy_events VALUES(?,?,?,?)',null,'WITHHELD',x.id,Date.now())
    insert.run(x.id,JSON.stringify(x))
   }
  }
  return new Map(all('SELECT * FROM '+table).map(x=>[x.id,JSON.parse(x.data)]))
 }
 let queue=Promise.resolve()
 function serialize(fn){
  const job=queue.then(async()=>{
   db.exec('BEGIN IMMEDIATE')
   try{const result=await fn();db.exec('COMMIT');return result}
   catch(e){db.exec('ROLLBACK');throw e}
  })
  queue=job.catch(()=>{})
  return job
 }
 return transaction(()=>({db,run,one,all,transaction:serialize,R:seed('restaurants'),D:seed('dishes')}))
}
