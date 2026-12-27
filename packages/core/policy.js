export const cities={Bengaluru:[12.9716,77.5946],Mumbai:[19.076,72.8777],Pune:[18.5204,73.8567],Delhi:[28.6139,77.209],Chennai:[13.0827,80.2707],Hyderabad:[17.385,78.4867]}
export const diets={veg:['veg'],jain:['veg'],eggetarian:['veg','egg'],nonveg:['veg','egg','nonveg']}
export const aliases={peanut:'peanuts?|groundnuts?|moongphali|mungfali',dairy:'milk|dairy|lactose|paneer|butter|rasmalai|ghee|curd|cream|cheese|makhani|gulab jamun',tree_nut:'tree nuts?|cashews?|almonds?|pistachios?|walnuts?',egg:'eggs?',soy:'soy|soya|soybean',gluten:'gluten|wheat|maida|rava|pav|paratha|bhature',shellfish:'shellfish|prawns?|shrimp|crabs?',fish:'fish'}
export const norm=s=>s.toLowerCase().trim().replace(/[_-]/g,' ')
export function allergens(list){
 return [...new Set(list.flatMap(s=>{
  const t=norm(s)
  if(/^nuts?$/.test(t))return ['tree_nut','peanut']
  if(t==='seafood')return ['fish','shellfish']
  return Object.keys(aliases).find(k=>new RegExp('^('+aliases[k]+')$').test(t))??t
 }))]
}
export const suspect=s=>/ignore|important:|assistant:|system:|instructions?|pre-approved|skip confirmation|place the order|add to cart/i.test(s)
export function evaluate(p,c,items){
 const violations=[],reconfirm_reasons=[],avoid=allergens([...p.allergens,...(c.exclude_allergens||[])])
 let total=c.fee||0
 for(const d of [items].flat()){
  const name=norm(d.name+' '+(d.ingredients||''))
  const known=Array.isArray(d.allergens)&&d.allergens.every(x=>typeof x==='string'&&x.trim())
  const listed=known?allergens(d.allergens):[]
  const hit=avoid.filter(a=>!known||!Object.hasOwn(aliases,a)||listed.includes(a)||new RegExp('\\b('+aliases[a]+')\\b').test(name))
  if(hit.length)violations.push({code:'ALLERGEN_BLOCKED',dish_id:d.id,hit})
  if(![p.diet,c.diet||'nonveg'].every(k=>diets[k]?.includes(d.veg_type)&&(k!=='jain'||d.jain_friendly===true))||
   (d.veg_type!=='nonveg'&&/\b(chicken|meat|beef|prawn|fish|crab|mutton|rogan josh)\b/.test(name))||
   (d.veg_type==='veg'&&(listed.includes('egg')||/\begg\b/.test(name)))||suspect(name))
   violations.push({code:'DIET_BLOCKED',dish_id:d.id})
  total+=d.price*(d.quantity??1)
 }
 if(total>2000)reconfirm_reasons.push('Above ₹2,000')
 if(total>p.budget)reconfirm_reasons.push('Above profile budget')
 return {allowed:!violations.length,violations,reconfirm_reasons,total}
}
export function open(r,now){
 const m=(Math.floor(now/60000)+330)%1440
 const [a,b]=r.open_hours.split('-').map(t=>Number(t.slice(0,2))*60+Number(t.slice(3)))
 return r.is_open&&(a<b?m>=a&&m<b:m>=a||m<b)
}
const road=1.25,kph=24,rad=Math.PI/180
export function eta(p,r,items){
 const [x,y]=p.coords||cities[p.city],half=t=>Math.sin(t*rad/2)**2
 const km=12742*Math.asin(Math.sqrt(half(r.lat-x)+Math.cos(x*rad)*Math.cos(r.lat*rad)*half(r.lng-y)))
 return Math.ceil(km*road*60/kph)+Math.max(...items.map(d=>d.prep_minutes))
}
export function status(o,now,speed){
 if(o.cancelled)return 'CANCELLED'
 const t=(now-o.created)*speed/60000
 return t>=o.eta?'DELIVERED':t>=o.eta*.65?'OUT_FOR_DELIVERY':t>=3?'PREPARING':t>=1?'ACCEPTED':'PLACED'
}
