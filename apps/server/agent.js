import {localModel,metrics,plan} from './planner.js'
import {connect} from './client.js'
import {aliases} from '../../packages/core/policy.js'
const yes=/^(yes|yes please|confirm|place order|haan|ha|ok|okay)[.! ]*$/i
const cuisines=['south indian','north indian','street food','healthy','seafood','chinese','dessert']
const words='dabeli upma custard rasmalai rasgulla vada sambar manchurian hakka chettinad kathi roll butter kadai sprouts bhel puri schezwan grilled bowl chicken prawn curry rice paneer dosa biryani egg fried noodles roti salad chikki chaat chole pizza pasta burger tea coffee drink thali idli quinoa khichdi fish crab mutton dal paratha pav bhaji samosa rasmalai brownie jamun tikka lemon'.split(' ')
export function parse(text){
 const t=text.toLowerCase().replace(/moongphali nahi/g,'no peanuts').replace(/do plate/g,'two').replace(/biryanis/g,'biryani').replace(/desserts/g,'dessert')
 const exclude_allergens=Object.entries(aliases).filter(([,v])=>new RegExp('(?:no |avoid |without |allergic to |exclude |allergy to )('+v+')\\b|\\b('+v+')[ -]free').test(t)).map(([k])=>k)
 const diet=/\bjain\b/.test(t)?'jain':/\beggetarian\b/.test(t)?'eggetarian':/\bveg(etarian)?\b/.test(t)&&!/non[ -]?veg/.test(t)?'veg':undefined
 const clean=t.replace(/(?:no |without |avoid |allergic to |exclude )\w+/g,'').replace(/\w+[ -]free/g,'')
 const cuisine=cuisines.find(k=>clean.includes(k))
 const from=t.match(/\bfrom\s+([^,]+?)(?:,|$)/)?.[1]
 const query=from||clean.split(/\W+/).map(w=>w.endsWith('s')&&words.includes(w.slice(0,-1))?w.slice(0,-1):w).filter(w=>words.includes(w)).join(' ')||undefined
 const budget=t.replace(/(\d+),(?=\d{3})/g,'$1').replace(/(?:rs\.?|inr)\s*(?=\d)/g,'').match(/(?:under|below|within|budget|up to)\s*₹?\s*(\d+)\b(?!\s*min)|(\d+)\s*ke andar/)
 const price=budget?Number(budget[1]||budget[2]):undefined
 const max_eta=Number(t.match(/(\d+)\s*min/)?.[1])||undefined
 const numberWords={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10}
 const numbered=t.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,k=>numberWords[k])
 const quantity=Number(numbered.match(/(?:order|add|make it|for|get|change to)\s+(\d+)\b/)?.[1])||Number(numbered.match(/^(\d+)\s+(?!min|ke andar)/)?.[1])||(/\btwo\b/.test(t)?2:1)
 const min_spice=/spicy|teekha/.test(t)&&!/less spicy|not spicy/.test(t)?4:undefined
 const max_spice=/mild|not spicy/.test(t)?2:undefined
 return {query,cuisine,diet,exclude_allergens,quantity,price,max_eta,min_spice,max_spice,light:/light|healthy/.test(t)}
}
export async function turn(base,token,text,state={},emit=()=>{},model=process.env.GENIE_LOCAL_MODEL?localModel:null){
 const client=process.env.GENIE_SDK==='1'?await (await import('./sdk.js')).sdk(base,token):await connect(base,token)
 const usage=metrics()
 try{
  const reply=await run(client,text,state,emit,model,usage)
  if(usage.calls&&usage.mode==='rules')usage.mode='fallback'
  const summary={request:text.slice(0,400),outcome:reply.kind,
   items:reply.data?.items?.map(d=>d.name).slice(0,5),suggestion:reply.data?.name}
  state.history=[...(state.history||[]),summary].slice(-8)
  reply.usage=usage
  return reply
 }
 finally{await client.close?.()}
}
async function run(client,text,state,emit,model,usage){
 let steps=0
 async function call(name,args={}){
  if(++steps>8)throw Error('Step limit')
  const result=await client.call(name,args)
  emit({name,args,result})
  return result
 }
 let t=text.toLowerCase().trim()
 const say=(kind,message,data)=>({kind,message,data})
 const error=x=>say('blocked',x.message+' '+x.next_action,x)
 const cart=await call('view_cart')
 const previous=state.pending
 if(!state.order_id&&cart.last_order_id)state.order_id=cart.last_order_id
 delete state.pending
 if(yes.test(t)){
  if(!previous)return say('ask','There is no active preview. What would you like to order?')
  const order=await call('place_order',{confirmation_id:previous})
  if(order.code==='RECONFIRMATION_REQUIRED'){
   state.pending=order.confirmation_id
   return say('reconfirm',order.message+'. Confirm ₹'+order.details.total+' again?',order)
  }
  if(order.code)return error(order)
  state.order_id=order.order_id
  delete state.avoid
  delete state.offer
  return say('placed','Order placed. Estimated arrival in '+order.eta+' min.',order)
 }
 if(/^(no|edit|stop|never mind)$/.test(t)){
  delete state.offer
  delete state.edit
  return say('edit','Checkout paused. Your cart is unchanged.')
 }
 if(/^(track|status|cancel order|cancel my order)/.test(t)){
  if(!state.order_id)return say('empty','No recent order in this chat.')
  const x=await call(t.startsWith('cancel')?'cancel_order':'track_order',{order_id:state.order_id})
  return x.code?error(x):say('status',x.status,x)
 }
 async function preview(){
  const x=await call('preview_order')
  if(x.code)return error(x)
  state.pending=x.confirmation_id
  return say('preview','Please review your cart. Confirm ₹'+x.total+' to '+x.profile.address+'?',x)
 }
 if(/^(preview|checkout|review cart)$/.test(t))return preview()
 if(/^(?:my usual|order my usual|repeat last order|same as last time)[.!]?$/.test(t)){
  if(!cart.usual)return say('empty','No previous dish is currently available for your profile.')
  state.offerVersion=cart.version
  state.offer={dish_id:cart.usual.id,quantity:1,exclude_allergens:state.avoid||[]}
  return say('suggestion','Your last pick was '+cart.usual.name+'. One costs INR '+cart.usual.price+' today. Say add it to review.')
 }
 let selected
 if(state.edit){
  const edit=state.edit
  delete state.edit
  if(edit.version!==cart.version)return say('blocked','Your cart changed. Please select the item again.')
  const index=['first','second','third','fourth'].indexOf(t.replace(/^(the )/,'').replace(/ one$/,''))
  const number=/^\d+$/.test(t)?Number(t)-1:index
  const candidates=cart.items.filter(x=>edit.ids.includes(x.id))
  const names=candidates.filter(x=>x.name.toLowerCase().includes(t)||x.id.toLowerCase()===t)
  selected=number>=0?candidates[number]:names.length===1?names[0]:null
  if(!selected)return say('blocked','I could not identify one item. Your cart is unchanged. Use the cart controls to edit it.')
  t=edit.text
 }
 let a=parse(t)
 if(/(?:allergic to|allergy to|without|avoid|free of) /.test(t)&&!a.exclude_allergens.length)
  return say('blocked','I cannot verify that exclusion. Check the ingredients with the restaurant before ordering.')
 if(state.avoid)a.exclude_allergens=[...new Set([...state.avoid,...a.exclude_allergens])]
 state.avoid=a.exclude_allergens
 if(state.offer&&/^(add (it|that|the alternative)|use alternative|try that|add alternative)$/.test(t)){
  const choice=state.offer
  delete state.offer
  if(state.offerVersion!==cart.version)return say('blocked','Your cart changed. Please request a fresh suggestion.')
  const x=await call('add_to_cart',choice)
  return x.code?error(x):preview()
 }
 delete state.offer
 const ask=msg=>{state.asked=true;return say('ask',msg)}
 const asked=state.asked
 state.asked=false
 const edit=/make it|swap|remove|cheaper|less spicy|change|delete/.test(t)
 const filter={max_total:a.price,max_eta:a.max_eta,exclude_allergens:a.exclude_allergens,diet:a.diet}
 let old
 if(edit){
  const target=t.split(/ for | with /)[0]
  const terms=target.split(/\W+/).filter(w=>words.includes(w))
  const matches=selected?[selected]:cart.items.filter(x=>terms.every(w=>x.name.toLowerCase().includes(w)))
  if(matches.length>1){
   state.edit={text:t,ids:matches.map(x=>x.id),version:cart.version}
   return ask('Which item? Reply with a number. '+matches.map((x,i)=>(i+1)+'. '+x.name).join(' / '))
  }
  if(!matches.length&&cart.items.length)return say('blocked','No matching item in the cart. Nothing changed.')
  if(matches.length!==1)return ask(cart.items.length?'Which single cart item should I edit?':'Your cart is empty. Which dish would you like?')
  old=matches[0]
  if(/remove|delete|make it/.test(t)){
   const x=await call('add_to_cart',{dish_id:old.id,mode:'set',quantity:/remove|delete/.test(t)?0:a.quantity,...filter})
   return x.code?error(x):x.items.length?preview():say('empty','Your cart is empty.')
  }
  a.query=parse(t.split(/ for | with /)[1]||'').query
  a.quantity=old.quantity
  if(t.includes('less spicy')){a.max_spice=old.spice_level-1;a.min_spice=undefined}
 }
 const browse=/\b(show|browse|recommend|suggest|options|available|menu|find|list|dikhao)\b/.test(t)&&!/\b(add|order|get me)\b/.test(t)
 const explicit=/\b(add|order|get me|bring|mangao|khilao)\b/.test(t)&&!/\b(no|never|not|don't|dont)\s+(?:add|order|bring|get)\b/.test(t)
 const denied=/\b(never|not|don't|dont|no)\s+(?:add|order|bring|get)\b/.test(t)
 if(denied)return say('edit','No items added. Your cart is unchanged.')
 const vague=/^(?:something nice|anything|order something|hi|hello|hungry|kuch bhi)[.! ]*$/.test(t)
 const useModel=model&&!edit&&!vague
 if(!useModel&&!edit&&!a.query&&!a.price&&!a.cuisine&&!a.diet&&!a.min_spice&&!a.max_spice&&!a.light&&!asked)
  return ask('What flavour, cuisine or budget would you like?')
 const remaining=cart.total-(old?old.price*old.quantity:0)
 const max_price=a.price?Math.floor((a.price-remaining)/a.quantity):undefined
 const params={...filter,query:a.query,cuisine:a.cuisine,max_price,min_spice:a.min_spice,max_spice:a.max_spice,max_eta:a.max_eta,restaurant_id:cart.restaurant?.id,limit:8}
 if(t.includes('cheaper')){params.max_price=Math.min(params.max_price??Infinity,old.price-1);params.sort='price'}
 if(a.light)params.sort='price'
 if(params.max_price<0||params.max_spice<0)return say('blocked','No lower option is possible. Your cart is unchanged.')
 if(params.max_eta===0||a.price===0)return say('blocked','No available match at zero price or delivery time.')
 const proposal=useModel?await plan({model,usage,state,cart,text,params,call,canAdd:explicit&&!browse}):null
 if(proposal?.tool==='clarify'&&!asked)return ask('What dish, cuisine or budget should I use?')
 if(!proposal&&!edit&&!asked&&!a.query&&!a.price&&!a.cuisine&&!a.diet&&!a.min_spice&&!a.max_spice&&!a.light)
  return ask('Which dish or cuisine would you like?')
 let dish=proposal?.dish
 if(!dish){
  const results=await call('search_restaurants',params)
  if(results.code)return error(results)
  dish=results.dishes.find(x=>x.id!==old?.id)
 }
 if(dish&&(browse||proposal?.tool==='suggest'||useModel&&!explicit)){
  state.offerVersion=cart.version
  state.offer={...filter,dish_id:dish.id,quantity:a.quantity}
  return say('suggestion',dish.name+' costs INR '+dish.price+' each, ETA '+dish.eta+' min. Say "add it" to review.',dish)
 }
 if(!dish){
  const parts=(a.query||'').split(' ').filter(w=>words.includes(w))
  const fallback={...params,query:undefined,cuisine:undefined,sort:'price',limit:12}
  let alt,venue
  for(const query of [...new Set(parts.slice(0,2)),undefined]){
   const near=await call('search_restaurants',{...fallback,query})
   alt=near.dishes?.find(x=>x.id!==old?.id)
   if(alt){venue=near.restaurants.find(r=>r.id===alt.restaurant_id)?.name;break}
  }
  const reason=[a.query,a.cuisine,a.price&&'INR '+a.price,a.max_eta&&a.max_eta+' min',a.diet||cart.profile.diet,...cart.profile.allergens,...a.exclude_allergens].filter(Boolean).join(' / ')
  const note='No open match for '+reason+' in '+cart.profile.city+'. Cart unchanged.'
  if(!alt){
   const cheapest=a.price&&!old?await call('search_restaurants',{...fallback,max_price:undefined,max_total:undefined,limit:1}):null
   const min=cheapest?.dishes?.[0]?.price
   const why=min?' The lowest eligible local option costs INR '+min+' per item, above this request.':' No eligible substitute fits the remaining limits.'
   return say('alternative',note+why)
  }
  state.offerVersion=cart.version
  state.offer={...filter,dish_id:alt.id,quantity:a.quantity,replace_dish_id:old?.id}
  venue??='a local restaurant'
  return say('alternative',note+' Instead, '+(old?'swap for ':'add ')+a.quantity+' x '+alt.name+' from '+venue+' (INR '+(alt.price*a.quantity)+' subtotal, '+alt.eta+' min). Say "add alternative" to review.',alt)
 }
 const x=await call('add_to_cart',{dish_id:dish.id,quantity:a.quantity,replace_dish_id:old?.id,...filter})
 if(x.code)return error(x)
 const result=await preview()
 result.message='Using your '+cart.profile.diet+' profile in '+cart.profile.city+'. '+result.message
 return result
}
