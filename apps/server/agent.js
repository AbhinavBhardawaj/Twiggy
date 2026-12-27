import {configuredModel,metrics,plan,provider} from './planner.js'
import {connect} from './client.js'
import {parse,command,isVague,position,signal,isMeal,cityIn,isDishWord,singular,normalise} from './language.js'
export {parse}
const unique=a=>[...new Set(a)]
const strict=['jain','veg','eggetarian','nonveg']
const base=name=>name.replace(/ \(.*/,'')
const rupees=n=>'₹'+n

export async function turn(origin,token,text,state={},emit=()=>{},model=provider()?configuredModel:null){
 const client=process.env.GENIE_SDK==='1'?await (await import('./sdk.js')).sdk(origin,token):await connect(origin,token)
 const usage=metrics()
 try{
  const reply=await run(client,text,state,emit,model,usage)
  if(usage.calls&&usage.mode==='rules')usage.mode='fallback'
  const summary={request:text.slice(0,400),outcome:reply.kind,
   items:reply.data?.items?.map(d=>d.name).slice(0,5),suggestion:reply.data?.name}
  state.history=[...(state.history||[]),summary].slice(-8)
  if(usage.calls){const p=provider();if(p)Object.assign(usage,{provider:p.kind,model:p.model})}
  reply.usage=usage
  return reply
 }
 finally{await client.close?.()}
}

async function run(client,text,state,emit,model,usage){
 let steps=0
 async function call(name,args={}){
  if(++steps>12)throw Error('Step limit')
  const result=await client.call(name,args)
  emit({name,args,result})
  return result
 }
 const say=(kind,message,data,extra)=>({kind,message,data,...extra})
 const error=x=>say('blocked',x.message+' '+x.next_action,x)
 const cart=await call('view_cart')
 const count=cart.items.length
 // Consent is single use. Any other message withdraws it before anything else happens.
 const pending=state.pending
 delete state.pending
 // A quantity given before a question applies to the very next message only.
 const want=state.want
 delete state.want
 if(!state.order_id&&cart.last_order_id)state.order_id=cart.last_order_id
 let t=normalise(text)
 const offer=state.offer
 let action=command(text)
 // "order it" after a suggestion selects the dish. It is only consent when a preview is open.
 if(action==='yes'&&!pending&&offer?.from==='suggestion')action='accept'

 async function preview(note=''){
  const x=await call('preview_order')
  if(x.code)return error(x)
  state.pending=x.confirmation_id
  if(state.unverified?.length)note+='Not checked, because the catalogue does not declare it: '+state.unverified.join(', ')+'. '
  return say('preview',note+'Please review your cart. Confirm '+rupees(x.total)+' to '+x.profile.address+'?',x)
 }
 const dishes=list=>list.map(d=>d.quantity+' × '+d.name).join(', ')
 function forget(){for(const k of ['avoid','diet','skip','unverified','offer','search','edit','want'])delete state[k]}

 if(action==='yes'){
  if(!pending)return say('ask','There is no active preview. What would you like to order?')
  const order=await call('place_order',{confirmation_id:pending})
  if(order.code==='RECONFIRMATION_REQUIRED'){
   state.pending=order.confirmation_id
   return say('reconfirm',order.message+'. Confirm '+rupees(order.details.total)+' again?',order)
  }
  if(order.code)return error(order)
  state.order_id=order.order_id
  forget()
  return say('placed','Order placed. Estimated arrival in '+order.eta+' min.',order)
 }
 if(action==='pause'){
  for(const k of ['offer','edit','search','want'])delete state[k]
  return say('edit','Checkout paused. Your cart is unchanged.')
 }
 if(action==='cancel'){
  if(pending||offer){
   delete state.offer
   return say('edit',pending?'Checkout cancelled. Nothing was ordered and your cart is unchanged.':'Okay, I dropped that suggestion. Your cart is unchanged.')
  }
  if(!state.order_id)return say('empty',count?'You have no recent order to cancel. Say "clear my cart" to empty it.':'You have no recent order to cancel.')
 }
 if(action==='cancel'||action==='track'){
  if(!state.order_id)return say('empty','No recent order in this chat.')
  const x=await call(action==='cancel'?'cancel_order':'track_order',{order_id:state.order_id})
  return x.code?error(x):say('status',x.status.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())+'. '+dishes(x.items)+' · '+rupees(x.total)+'.',x)
 }
 if(action==='clear'){
  if(!count)return say('empty','Your cart is already empty.')
  let x
  for(const d of cart.items.slice(0,6)){
   x=await call('add_to_cart',{dish_id:d.id,mode:'set',quantity:0})
   if(x.code)return error(x)
  }
  for(const k of ['offer','search','edit','want'])delete state[k]
  return x.items.length?say('cart','Removed six items. '+dishes(x.items)+' left. Say "clear my cart" again.',x):say('empty','Your cart is empty.')
 }
 if(action==='preview')return preview()
 if(action==='cart'){
  if(!count)return say('empty','Your cart is empty. What sounds good?')
  return say('cart','You have '+dishes(cart.items)+' from '+cart.restaurant.name+'. Total '+rupees(cart.total)+', about '+cart.eta+' min. Say "review cart" to check out.',cart)
 }
 if(action==='profile')return say('info','For safety I cannot change your address, diet, allergens or budget from chat. Open Preferences to edit them. You can always add a stricter limit here, such as "no dairy".')
 if(action==='thanks')return say('info','Happy to help. Tell me when you are hungry again.')
 if(action==='help')return say('info','Tell me a dish, taste or budget, such as "something spicy under 300, no peanuts". I check your preferences, show the total and order only after you confirm.')
 if(action==='usual'){
  if(!cart.usual)return say('empty','No previous dish is currently available for your profile.')
  state.offerVersion=cart.version
  state.offer={from:'suggestion',dish_id:cart.usual.id,quantity:1,exclude_allergens:state.avoid||[]}
  return say('suggestion','Your last pick was '+cart.usual.name+'. One costs '+rupees(cart.usual.price)+' today. Say "add it" to review.',cart.usual)
 }
 const stale=()=>{delete state.offer;delete state.search;return say('blocked','Your cart changed. Please request a fresh suggestion.')}
 async function take(choice){
  delete state.offer
  if(state.offerVersion!==cart.version)return stale()
  const {from,...args}=choice
  const x=await call('add_to_cart',args)
  return x.code?error(x):preview()
 }
 if(action==='accept'){
  if(!offer)return say('ask','Which dish would you like me to add?')
  return take(offer)
 }

 // A numbered reply refers to an open question first, then to the last list of suggestions.
 let selected
 if(state.edit){
  const edit=state.edit
  delete state.edit
  const candidates=cart.items.filter(x=>edit.ids.includes(x.id))
  const at=position(t,candidates.length)
  const names=candidates.filter(x=>x.name.toLowerCase().includes(t)||x.id.toLowerCase()===t)
  selected=at>=0?candidates[at]:names.length===1?names[0]:null
  if(edit.version!==cart.version)return say('blocked','Your cart changed. Please select the item again.')
  if(selected)t=edit.text
  else if(!signal(parse(t)))return say('blocked','I could not identify one item. Your cart is unchanged. Use the cart controls to edit it.')
 }else if(state.search){
  const at=position(t,state.search.ids.length)
  if(at>=0)return take({...state.search.filter,dish_id:state.search.ids[at],quantity:state.search.quantity})
 }

 const a=parse(t)
 if(a.unknown.length){
  delete state.offer
  state.unverified=unique([...(state.unverified||[]),...a.unknown]).slice(-8)
  return say('blocked','I cannot verify that exclusion ('+a.unknown.join(', ')+'). The catalogue does not list it. Check with the restaurant before ordering.')
 }
 const away=cityIn(t)
 if(away&&away!==cart.profile.city)return say('info','Your delivery city is '+cart.profile.city+'. Change it in Preferences to order in '+away+'.')
 // Restrictions mentioned in chat stay active until an order is placed. They only tighten.
 state.avoid=a.exclude_allergens=unique([...(state.avoid||[]),...a.exclude_allergens])
 state.skip=a.dislike=unique([...(state.skip||[]),...a.dislike]).filter(w=>!(a.query||'').split(' ').includes(w))
 if(state.diet&&(!a.diet||strict.indexOf(state.diet)<strict.indexOf(a.diet)))a.diet=state.diet
 if(a.diet)state.diet=a.diet
 const reject=d=>a.dislike.some(w=>new RegExp('\\b'+w+'\\b').test(d.name.toLowerCase()))
 delete state.offer

 const ask=msg=>{state.asked=true;if(a.counted&&!count)state.want=a.quantity;return say('ask',msg)}
 const asked=state.asked
 state.asked=false
 const filter={max_total:a.price,max_eta:a.max_eta,exclude_allergens:a.exclude_allergens,diet:a.diet}
 const resize=a.relative||a.counted&&/\b(?:make (?:it|that|them)|change (?:it|that|them|quantity)?\s*to|only|just|instead of)\b/.test(t)&&!a.query
 const removing=/\b(?:remove|delete|drop|take out|hatao|hata do|nikal do)\b/.test(t)
 const swapping=/\b(?:swap|replace|change|switch|badal|instead|cheaper|spicier|less spicy|less teekha|milder|make (?:it|that) (?:mild|spicy|teekha|less))\b/.test(t)
 const edit=removing||swapping||!!resize||/\b(?:make it|make that)\b/.test(t)

 let old
 if(edit){
  // "yes but make it two" right after a suggestion sizes that suggestion.
  if(!count&&resize&&offer?.from==='suggestion')return take({...offer,quantity:a.relative==='double'?2*offer.quantity:a.relative?offer.quantity+a.relative:a.quantity})
  if(!count)return ask('Your cart is empty. Which dish would you like?')
  const [target,wanted='']=t.split(/ for | with | to (?=[a-z])/)
  const terms=target.split(/[^a-z]+/).map(singular).filter(isDishWord)
  const matches=selected?[selected]:cart.items.filter(x=>terms.every(w=>x.name.toLowerCase().includes(w)))
  if(matches.length>1){
   state.edit={text:t,ids:matches.map(x=>x.id),version:cart.version}
   return ask('Which item? Reply with a number. '+matches.map((x,i)=>(i+1)+'. '+x.name).join(' / '))
  }
  // "make it a biryani" names the new dish, not an existing item.
  const renamed=!matches.length&&count===1&&!removing&&/\b(?:make (?:it|that)|instead|change (?:it|that))\b/.test(t)
  if(!matches.length&&!renamed)return say('blocked','That is not in your cart. You have '+dishes(cart.items)+'. Nothing changed.')
  old=matches[0]||cart.items[0]
  if(removing||resize){
   const quantity=removing?0:a.relative==='double'?old.quantity*2:a.relative?old.quantity+a.relative:a.quantity
   const x=await call('add_to_cart',{dish_id:old.id,mode:'set',quantity,...(removing?{}:filter)})
   return x.code?error(x):x.items.length?preview():say('empty','Your cart is empty.')
  }
  const next=parse(wanted)
  a.query=renamed?a.query:next.query
  a.quantity=old.quantity
  if(/less (?:spicy|teekha)|milder/.test(t)){a.max_spice=old.spice_level-1;a.min_spice=undefined}
  if(/spicier/.test(t)){a.min_spice=old.spice_level+1;if(a.min_spice>5)return say('blocked','That is already the highest spice level. Nothing changed.')}
  // "same but cheaper" keeps the kind of dish where possible.
  if(/cheaper|spicier/.test(t)&&!a.query)a.query=base(old.name).toLowerCase().split(' ').filter(isDishWord).at(-1)
  if(!a.query&&!a.cuisine&&!a.min_spice&&a.max_spice===undefined&&!a.price)return ask('What should I replace '+old.name+' with?')
 }
 if(!edit&&want&&!a.counted)a.quantity=want

 // One more page of the last suggestion list.
 if(action==='more'){
  const last=state.search
  if(!last)return ask('What flavour, cuisine or budget would you like?')
  const found=await call('search_restaurants',last.params)
  if(found.code)return error(found)
  const next=(found.dishes||[]).filter(d=>!reject(d)&&!last.shown.includes(base(d.name)))
  if(!next.length)return say('info','That is everything that matches. Try another dish, cuisine or budget.')
  return suggest(next,found.restaurants,last.params,last.filter,last.quantity,last.shown)
 }
 const denied=/\b(?:never|not|don't|dont|no)\s+(?:add|order|bring|get|place)\b/.test(t)
 const browse=(/\?$/.test(t)||/\b(?:show|browse|recommend|suggest|options|available|menu|find|list|dikhao|which|what|any)\b/.test(t))&&(denied||!/\b(?:add|order|get me)\b/.test(t))
 if(denied&&!browse)return say('edit','No items added. Your cart is unchanged.')
 const vague=isVague(t)
 const useModel=model&&!edit&&(!vague||isMeal(t))
 if(!useModel&&!edit&&!signal(a)){
  // After one question, a second open answer gets a safe default. Unrecognised text never does.
  if(!(asked&&vague))return ask(vague||!asked?'What flavour, cuisine or budget would you like?':'I did not catch a dish or taste. Try "dosa", "something mild" or "under 250".')
 }

 const single=old&&count===1
 const remaining=cart.total-(old?old.price*old.quantity:0)
 const max_price=a.price?Math.floor((a.price-remaining)/a.quantity):undefined
 const params={...filter,query:[a.venue,a.query].filter(Boolean).join(' ')||undefined,cuisine:a.cuisine,max_price,min_spice:a.min_spice,max_spice:a.max_spice,
  restaurant_id:single?undefined:cart.restaurant?.id,limit:20}
 if(t.includes('cheaper')){params.max_price=Math.min(params.max_price??Infinity,old.price-1);params.sort='price'}
 if(a.light||a.cheap)params.sort='price'
 if(params.max_price<0||params.max_spice<0)return say('blocked','No lower option is possible. Your cart is unchanged.')
 if(params.max_eta===0||a.price===0)return say('blocked','No available match at zero price or delivery time.')

 function suggest(list,restaurants,params,filter,quantity,shown=[]){
  const seen=new Set(shown),choices=[]
  for(const d of list){
   if(seen.has(base(d.name))||choices.length===4)continue
   seen.add(base(d.name))
   choices.push({id:d.id,name:d.name,price:d.price,rating:d.rating,spice_level:d.spice_level,veg_type:d.veg_type,jain_friendly:d.jain_friendly,
    allergens:d.allergens,eta:d.eta,restaurant:restaurants.find(r=>r.id===d.restaurant_id)?.name})
  }
  const [d]=choices
  state.offerVersion=cart.version
  state.offer={...filter,from:'suggestion',dish_id:d.id,quantity}
  state.search={params,filter,quantity,ids:choices.map(x=>x.id),shown:[...seen]}
  const more=choices.length>1?' You can also reply with a number from 1 to '+choices.length+'.':''
  return say('suggestion',d.name+' costs '+rupees(d.price)+', about '+d.eta+' min. Say "add it" to review.'+more,d,{choices,limits:filter,quantity})
 }

 // Two dishes in one message must come from one restaurant.
 if(a.parts&&!edit&&!browse){
  const pair=await both()
  if(pair)return pair
 }
 async function both(){
  const lists=[]
  for(const part of a.parts){
   const x=await call('search_restaurants',{...params,query:part.query,max_price:undefined,limit:50})
   if(x.code)return error(x)
   lists.push((x.dishes||[]).filter(d=>!reject(d)))
  }
  const [p,q]=a.parts
  if(lists.some(l=>!l.length)){
   const missing=a.parts.filter((_,i)=>!lists[i].length).map(x=>x.query).join(' or ')
   const other=lists.findIndex(l=>l.length)
   if(other<0)return null
   const d=lists[other][0]
   state.offerVersion=cart.version
   state.offer={...filter,from:'alternative',dish_id:d.id,quantity:a.parts[other].quantity}
   return say('alternative','No open match for '+missing+' in '+cart.profile.city+'. Cart unchanged. I can add '+a.parts[other].quantity+' × '+d.name+' ('+rupees(d.price*a.parts[other].quantity)+'). Say "add alternative" to review.',d)
  }
  let best
  for(const x of lists[0])for(const y of lists[1]){
   if(x.restaurant_id!==y.restaurant_id||x.id===y.id)continue
   const total=remaining+x.price*p.quantity+y.price*q.quantity
   if(a.price&&total>a.price)continue
   if(!best||x.rating+y.rating>best.score)best={x,y,score:x.rating+y.rating}
  }
  if(!best)return say('alternative','No single open restaurant has both '+p.query+' and '+q.query+' within your limits. One order uses one restaurant. Which one should I look for?')
  for(const [d,quantity] of [[best.x,p.quantity],[best.y,q.quantity]]){
   const x=await call('add_to_cart',{dish_id:d.id,quantity,...filter})
   if(x.code)return error(x)
  }
  return preview()
 }

 const proposal=useModel?await plan({model,usage,state,cart,text,params:{...params,limit:undefined},call,canAdd:!browse,reject}):null
 if(proposal?.tool==='clarify'&&!asked&&!signal(a))return ask('What dish, cuisine or budget should I use?')
 if(!proposal?.dish&&!edit&&!signal(a)&&!(asked&&vague))return ask('Which dish or cuisine would you like?')
 let found=proposal?.dishes||[],restaurants=proposal?.restaurants||[],later
 if(!proposal?.dish){
  const results=await call('search_restaurants',params)
  if(results.code)return error(results)
  found=results.dishes.filter(x=>x.id!==old?.id&&!reject(x))
  if(a.fast)found.sort((x,y)=>x.eta-y.eta)
  restaurants=results.restaurants
  later=results.closed_now
 }
 const dish=found[0]
 if(dish&&(browse||proposal?.tool==='suggest'))return suggest(found,restaurants,params,filter,a.quantity)
 if(!dish){
  const parts=(a.query||'').split(' ').filter(isDishWord)
  const fallback={...params,query:undefined,cuisine:undefined,sort:'price',limit:20}
  let alt,venue
  for(const query of unique([...(a.venue&&a.query?[a.query]:[]),...parts.slice(0,2),undefined])){
   if(steps>5)break
   const near=await call('search_restaurants',{...fallback,query})
   alt=near.dishes?.find(x=>x.id!==old?.id&&!reject(x))
   if(alt){venue=near.restaurants.find(r=>r.id===alt.restaurant_id)?.name;break}
  }
  const reason=[a.venue,a.query,a.cuisine,a.price&&rupees(a.price),a.max_eta&&a.max_eta+' min',a.diet||cart.profile.diet,
   ...unique([...cart.profile.allergens,...a.exclude_allergens]).map(x=>'no '+x.replace('_',' ')),...a.dislike.map(x=>'no '+x)].filter(Boolean).join(' / ')
  const note='No open match for '+reason+' in '+cart.profile.city+'. Cart unchanged.'
  if(!alt&&later){
   const {dish,restaurant,open_hours}=later.example
   return say('alternative','The kitchens in '+cart.profile.city+' that match are closed right now. '+dish+' from '+restaurant+' is available '+open_hours.replace('-',' to ')+' IST. Your cart is unchanged.')
  }
  if(!alt){
   const cheapest=a.price&&!old?await call('search_restaurants',{...fallback,max_price:undefined,max_total:undefined,limit:1}):null
   const min=cheapest?.dishes?.[0]?.price
   const why=min?' The lowest eligible local option costs '+rupees(min)+' per item, above this request.':' No eligible substitute fits the remaining limits.'
   return say('alternative',note+why)
  }
  state.offerVersion=cart.version
  state.offer={...filter,from:'alternative',dish_id:alt.id,quantity:a.quantity,replace_dish_id:old?.id}
  venue??='a local restaurant'
  return say('alternative',note+' Instead, '+(old?'swap for ':'add ')+a.quantity+' × '+alt.name+' from '+venue+' ('+rupees(alt.price*a.quantity)+' subtotal, '+alt.eta+' min). Say "add alternative" to review.',alt)
 }
 const x=await call('add_to_cart',{dish_id:dish.id,quantity:a.quantity,replace_dish_id:old?.id,...filter})
 if(x.code)return error(x)
 delete state.want
 return preview('Using your '+(a.diet||cart.profile.diet)+' profile in '+cart.profile.city+'. ')
}
