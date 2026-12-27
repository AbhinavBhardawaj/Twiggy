import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
export async function sdk(base,token){
 const client=new Client({name:'Twiggy Genie',version:'1.0.0'})
 const transport=new StreamableHTTPClientTransport(new URL('/mcp',base),{
  requestInit:{headers:{Authorization:'Bearer '+token}}
 })
 try{
  await client.connect(transport,{timeout:8000})
  return {
   call:async(name,args={})=>(await client.callTool({name,arguments:args},undefined,{timeout:8000})).structuredContent,
   close:()=>client.close()
  }
 }catch(error){await client.close();throw error}
}
