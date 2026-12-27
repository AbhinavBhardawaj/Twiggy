import {choose} from './model.js'
import {connect} from './client.js'
import {aliases} from '../../packages/core/policy.js'
const yes=/^(yes|yes please|confirm|place order|haan|ha|ok|okay)[.! ]*$/i
const cuisines=['south indian','north indian','street food','healthy','seafood','chinese','dessert']
const words='chicken prawn curry rice paneer dosa biryani egg fried noodles roti salad chikki chaat chole pizza pasta burger tea coffee drink thali idli quinoa khichdi fish crab mutton dal paratha pav bhaji samosa rasmalai brownie jamun tikka lemon'.split(' ')
export function parse(text){
 const t=text.toLowerCase().replace(/moongphali nahi/g,'no peanuts').replace(/do plate/g,'two').replace(/biryanis/g,'biryani').replace(/desserts/g,'dessert')
 const exclude_allergens=Object.entries(aliases).filter(([,v])=>new RegExp('(?:no |avoid |without |allergic to |exclude |allergy to )('+v+')\\b|\\b('+v+')[ -]free').test(t)).map(([k])=>k)
 const diet=/\bjain\b/.test(t)?'jain':/\beggetarian\b/.test(t)?'eggetarian':/\bveg(etarian)?\b/.test(t)&&!/non[ -]?veg/.test(t)?'veg':undefined
 const clean=t.replace(/(?:no |without |avoid |allergic to |exclude )\w+/g,'').replace(/\w+[ -]free/g,'')
 const cuisine=cuisines.find(k=>clean.includes(k))
 const from=t.match(/\bfrom\s+([^,]+?)(?:,|$)/)?.[1]
 const query=from||clean.split(/\W+/).filter(w=>words.includes(w)).join(' ')||undefined
 const budget=t.match(/(?:under|below|within|budget|up to)\s*₹?\s*(\d+)|(\d+)\s*ke andar/)
 const price=budget?Number(budget[1]||budget[2]):undefined
 const max_eta=Number(t.match(/(\d+)\s*min/)?.[1])||undefined
 const quantity=Number(t.match(/(?:order|add|make it|for|get)\s+(\d+)\b/)?.[1])||(/\btwo\b/.test(t)?2:1)
 const min_spice=/spicy|teekha/.test(t)&&!/less spicy|not spicy/.test(t)?4:undefined
 const max_spice=/mild|not spicy/.test(t)?2:undefined
 return {query,cuisine,diet,exclude_allergens,quantity,price,max_eta,min_spice,max_spice,light:/light|healthy/.test(t)}
}
export async function turn(base,token,text,state={},emit=()=>{}){
 const client=process.env.GENIE_SDK==='1'?await (await import('./sdk.js')).sdk(base,token):await connect(base,token)
 try{return await run(client,text,state,emit)}
 finally{await client.close?.()}
}
async function run(client,text,state,emit){
 let steps=0
 async function call(name,args={}){
  if(++steps>8)throw Error('Step limit')
  const result=await client.call(name,args)
  emit({name,args,result})
  return result
 }
 const t=text.toLowerCase().trim()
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
 if(/^(no|edit|stop|never mind)$/.test(t))return say('edit','Checkout paused. Your cart is unchanged.')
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
  state.offer={dish_id:cart.usual.id,quantity:1,exclude_allergens:state.avoid||[]}
  return say('suggestion','Your last pick was '+cart.usual.name+'. One costs INR '+cart.usual.price+' today. Say add it to review.')
 }
 let a=parse(t)
 if(/(?:allergic to|allergy to|without|avoid|free of) /.test(t)&&!a.exclude_allergens.length)
  return say('blocked','I cannot verify that exclusion. Check the ingredients with the restaurant before ordering.')
 if(state.avoid)a.exclude_allergens=[...new Set([...state.avoid,...a.exclude_allergens])]
 state.avoid=a.exclude_allergens
 if(state.offer&&/^(add (it|that|the alternative)|use alternative|try that|add alternative)$/.test(t)){
  const choice=state.offer
  delete state.offer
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
  const matches=cart.items.filter(x=>terms.every(w=>x.name.toLowerCase().includes(w)))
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
 if(!edit&&!a.query&&!a.price&&!a.cuisine&&!a.diet&&!a.min_spice&&!a.max_spice&&!a.light&&!asked)
  return ask('What flavour, cuisine or budget would you like?')
 const remaining=cart.total-(old?old.price*old.quantity:0)
 const max_price=a.price?Math.floor((a.price-remaining)/a.quantity):undefined
 const params={...filter,query:a.query,cuisine:a.cuisine,max_price,min_spice:a.min_spice,max_spice:a.max_spice,max_eta:a.max_eta,restaurant_id:cart.restaurant?.id,limit:8}
 if(t.includes('cheaper')){params.max_price=old.price-1;params.sort='price'}
 if(a.light)params.sort='price'
 if(params.max_price<0||params.max_spice<0)return say('blocked','No lower option is possible. Your cart is unchanged.')
 if(params.max_eta===0||a.price===0)return say('blocked','No available match at zero price or delivery time.')
 const results=await call('search_restaurants',params)
 if(results.code)return error(results)
 const dish=await choose(t,results.dishes.filter(x=>x.id!==old?.id))
 if(!dish){
  const near=await call('search_restaurants',{...filter,max_price,restaurant_id:params.restaurant_id,sort:'price',limit:1})
  const alt=near.dishes?.[0]
  if(alt)state.offer={...filter,dish_id:alt.id,quantity:1}
  return say('alternative','No open match for '+[a.query,a.cuisine,a.price&&'₹'+a.price,a.max_eta&&a.max_eta+' min',a.diet||cart.profile.diet,...cart.profile.allergens,...a.exclude_allergens].filter(Boolean).join(' · ')+' in '+cart.profile.city+'. Nothing added.'+(alt?' Alternative for review: '+alt.name+' (₹'+alt.price+', '+alt.eta+' min). Say add alternative to add one instead.':''),alt)
 }
 const x=await call('add_to_cart',{dish_id:dish.id,quantity:a.quantity,replace_dish_id:old?.id,...filter})
 if(x.code)return error(x)
 const result=await preview()
 result.message='Using your '+cart.profile.diet+' profile in '+cart.profile.city+'. '+result.message
 return result
}
