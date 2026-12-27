import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {provider} from '../../apps/server/planner.js'
function run(...args){
 const r=spawnSync(process.execPath,['packages/evals/run.js',...args],{stdio:'inherit'})
 if(r.status!==0)throw Error('Evaluation incomplete. No comparison published.')
}
function read(name){return JSON.parse(fs.readFileSync('docs/'+name+'.json','utf8'))}
run()
const baseline=read('results')
const report={baseline:baseline.summary,model:null,generatedAt:new Date().toISOString()}
const save=()=>fs.writeFileSync('docs/comparison.json',JSON.stringify(report,null,2))
save()
const p=provider()
let available=p?.kind==='hosted'
if(p?.kind==='local')try{
 const res=await fetch('http://127.0.0.1:11434/api/tags',{redirect:'error',signal:AbortSignal.timeout(2000)})
 available=(await res.json()).models.some(m=>m.name===p.model||m.name===p.model+':latest')
}catch{}
if(!available){
 report.status='Skipped: no model available. Set GENIE_LOCAL_MODEL to an installed Ollama model, or the GENIE_LLM_* variables.'
 save()
 console.log(report.status)
 process.exitCode=2
}else{
 run('--model')
 const test=read('model-results')
 report.model=test.summary
 report.tasks=test.rows.map((r,i)=>({id:r.id,rules:baseline.rows[i].success,hybrid:r.success,
  modes:r.usage.map(x=>x.mode),fallback:r.usage.map(x=>x.fallback).filter(Boolean),tokens:r.tokens,ms:r.ms}))
 report.status='complete'
 save()
}
