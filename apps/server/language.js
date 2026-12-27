// Deterministic English and Hinglish understanding. Pure functions, no I/O.
// Anything read here can only narrow a search or tighten a limit.
import {aliases,cities} from '../../packages/core/policy.js'

export const cuisines=['south indian','north indian','street food','healthy','seafood','chinese','dessert']
export const vocabulary=new Set(('dabeli upma custard rasmalai vada sambar manchurian hakka chettinad kathi roll butter kadai sprouts bhel puri pani '+
 'schezwan grilled bowl chicken prawn curry rice paneer dosa biryani egg fried noodles salad chikki chaat chole bhature thali idli quinoa khichdi '+
 'millet fish crab mutton rogan josh dal makhani paratha aloo pav bhaji brownie gulab jamun tikka lemon jeera chilli masala mysore medu rava kung pao hyderabadi').split(' '))
// Common requests outside this catalogue. Recognising them gives an honest "not available".
const elsewhere=new Set('pizza pasta burger tea coffee chai drink juice lassi soup momo sushi sandwich shawarma naan roti samosa cake icecream maggi poha rasgulla pancake taco ramen kebab wrap fries'.split(' '))
export const isDishWord=w=>vocabulary.has(w)||elsewhere.has(w)
const numbers={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,dozen:12,couple:2,ek:1,teen:3,char:4,chaar:4,paanch:5,panch:5,chhe:6,saat:7,aath:8,nau:9,das:10}
// Ingredients the catalogue does not declare, so an exclusion cannot be verified.
const undeclared='onions?|garlic|mushrooms?|sesame|til|mustard|coconut|msg|sugar|beef|pork|honey|chilli powder|celery|lupin|sulphites?|corn|potato(?:es)?|tomato(?:es)?'
const stop=new Set('i am im me my we the a an any all some please and or but with in on for of to is are it that this order add get want would like give under below within less than rs inr more problem thanks thank rush idea matter worries preference preferences one need issue'.split(' '))
const rx=(p,f='g')=>new RegExp(p,f)
const known=Object.entries({...aliases,nuts:'nuts?|dry fruits?',seafood:'seafood'})

export function normalise(text){
 let t=' '+text.toLowerCase().normalize('NFKC').replace(/[’‘`]/g,"'").replace(/(\d),(?=\d{3})/g,'$1').replace(/\s+/g,' ')+' '
 const swaps=[
  [/\b(?:biriyani|briyani|biryanis|biriyanis)\b/g,'biryani'],[/\b(?:non[ -]?vegetarian|non[ -]veg)\b/g,'nonveg'],
  [/\bice[ -]cream\b/g,'icecream'],[/\b(?:tikha|teekhi|tikhi|teekhe|chatpata|chatpati|mirchi wala)\b/g,'teekha'],
  [/\b(?:meetha|meethi|mitha|mithai|sweets?|desserts)\b(?! corner| junction| kitchen| co\b)/g,'dessert'],[/\b(?:sasta|saste|sasti)\b/g,'cheap'],
  [/\b(?:mungfali|moongfali|moong phali)\b/g,'moongphali'],[/\banda\b/g,'egg'],[/\b(?:doodh|dudh)\b/g,'milk'],[/\bmurg[ha]*\b/g,'chicken'],[/\bchawal\b/g,'rice'],
  [/\b(?:beverages?|drinks)\b/g,'drink'],[/\bdhokla\b/g,'dhokla'],[/\b(?:nahin|nahi|nai)\b/g,'nahi'],
  [/\b(?:aadhe|adhe|aadha) ghant[ae]\b|\bhalf an hour\b|\bhalf hour\b/g,'30 min'],[/\b(?:an|one|1|ek) (?:hour|ghant[ae])\b/g,'60 min'],
  [/\b(\d+(?:\.\d+)?)k\b/g,(_,n)=>String(Math.round(n*1000))]
 ]
 for(const [a,b] of swaps)t=t.replace(a,b)
 // Hinglish "do" (two) only when it counts something, never in "do not" or "bhej do".
 t=t.replace(/\bdo (?=(?:plates?|aur|more|portions?)\b)/g,'two ').replace(/\bdo (\w+)/g,(all,w)=>isDishWord(singular(w))?'two '+w:all)
 return t.trim()
}
export const singular=w=>isDishWord(w)?w:w.endsWith('es')&&isDishWord(w.slice(0,-2))?w.slice(0,-2):w.endsWith('s')&&isDishWord(w.slice(0,-1))?w.slice(0,-1):w

// Returns declared allergens, disliked dish words, unverifiable items and the text without exclusions.
export function exclusions(t){
 const avoid=new Set(),dislike=new Set(),unknown=new Set()
 let rest=t
 const sort=(raw,strict)=>{
  const item=raw.trim().replace(/^(?:the|any|all|some|extra|added|eating|to) /,'').replace(/ se$/,'')
  if(!item)return false
  const hits=known.filter(([,v])=>rx('^(?:'+v+')$','').test(item)).map(([k])=>k)
  if(hits.length){hits.forEach(k=>k==='nuts'?(avoid.add('tree_nut'),avoid.add('peanut')):k==='seafood'?(avoid.add('fish'),avoid.add('shellfish')):avoid.add(k));return true}
  if(vocabulary.has(singular(item))){dislike.add(singular(item));return true}
  if(rx('^(?:'+undeclared+')$','').test(item)){unknown.add(item);return true}
  if(strict&&item.split(' ').length<3&&!stop.has(item.split(' ')[0])){unknown.add(item);return true}
  return false
 }
 // "no X, Y or Z" / "allergic to X and Y"
 const lead="(allerg(?:ic|y|ies) (?:to|with|from)|intolerant (?:to|of)|intolerance (?:to|for)|(?:can ?not|can't|cant|don't|dont|do not|never|won't)(?: really)? (?:eat|have|want|like|take|include|add|give me)|avoid(?:ing)?|without|exclud(?:e|ing)|except|minus|skip|hold the|bina|free (?:of|from)|not?(?: any)?)"
 rest=rest.replace(rx("(\\bnot |\\bno longer )?\\b"+lead+" ([a-z' -]+(?:(?:,| or | and | nor | aur | ya |&) ?[a-z' -]+)*)"),(all,neg,verb,list)=>{
  if(neg)return ' . '+list.split(',').slice(1).join(',')
  const strict=/allerg|intoleran/.test(verb),parts=list.split(/(,| or | and | nor | aur | ya |&)/)
  let used=0
  for(let i=0;i<parts.length;i+=2){
   const words=parts[i].trim().replace(/^(?:no|or|and|any|the) /,'').split(' ')
   let n=Math.min(3,words.length)
   while(n&&!sort(words.slice(0,n).join(' '),strict&&!i&&n===1))n--
   if(!n)break
   used+=parts[i].length+(parts[i-1]?.length||0)
   if(n<words.length){used-=parts[i].trim().length-words.slice(0,n).join(' ').length;break}
  }
  return used?' . '+all.slice(all.length-list.length+used):all
 })
 // "peanut allergy", "peanut-free", "moongphali nahi", "peanut ke bina"
 const trail='[ -](?:se )?(?:allergy|allergies|allergic|intoleran(?:t|ce)|free|nahi|mat (?:dal|daal)\\w*|ke bina|ke bagair)\\b'
 rest=rest.replace(rx('\\b([a-z]+(?: [a-z]+)?)'+trail),(all,item)=>{
  if(sort(item,false))return ' . '
  const last=item.split(' ').at(-1)
  if(sort(last,/allerg|intoleran/.test(all)&&last!=='food'))return all.slice(0,all.indexOf(last))+' . '
  return all
 }).replace(/\b(?:ke|hai|please|mujhe) \. /g,' . ')
 return {avoid:[...avoid],dislike:[...dislike],unknown:[...unknown],rest:rest.replace(/\s+/g,' ').trim()}
}

const money='(?:₹|rs\\.?|inr|rupees)?\\s*'
export function parse(text){
 let t=normalise(text)
 const ex=exclusions(t)
 let rest=ex.rest
 const diet=/\bjain\b/.test(rest)&&!/\bnot (?:a )?jain\b/.test(t)?'jain':/\begg?etarian\b/.test(rest)?'eggetarian':
  /\b(?:pure veg|veg|vegetarian|veggie|vegan|shakahari)\b/.test(rest)&&!/\b(?:not|isn't|no longer) (?:a |pure )?veg/.test(t)&&!/\bnonveg\b/.test(t)?'veg':undefined
 const avoid=new Set(ex.avoid)
 if(/\bvegan\b/.test(rest))for(const k of ['dairy','egg'])avoid.add(k)
 // Consume times, then prices, so leftover numbers can only be quantities.
 let max_eta,price
 rest=rest.replace(/(?:in |within |under |max |by )?(\d+) ?(?:min(?:ute)?s?|mins)\b(?: mein| me)?/g,(_,n)=>{max_eta=Math.min(max_eta??Infinity,+n);return ' . '})
 rest=rest.replace(rx('\\b(?:under|below|within|less than|cheaper than|at most|not more than|no more than|more than|max(?:imum)?(?: of)?|budget(?: of| is| hai)?|up ?to|i (?:only )?have(?: only)?|limit(?: of| is)?)\\s*'+money+'(\\d+)\\b(?: ?(?:rs|rupees|bucks|inr|₹))?'),(all,n)=>{
  if(/^more than/.test(all))return all
  price=Math.min(price??Infinity,+n);return ' . '})
 rest=rest.replace(/(?:₹|\brs\.?|\binr)\s*(\d+)\b|\b(\d+)\s*(?:rupees|rupaye|rupay|rs|bucks|inr)\b(?: (?:ke andar|tak|max|se kam|mein))?|\b(\d+) (?:ke andar|tak|max|se kam|or less)\b/g,(_,a,b,c)=>{price=Math.min(price??Infinity,+(a||b||c));return ' . '})
 // Venue phrases may contain numbers and dish words, so take them out before counting.
 let venue
 rest=rest.replace(/\bfrom (?:the )?([a-z][\w' ]*?)(?= whatever| please| under| with| for| and |[,.]|$)/,(all,v)=>{
  if(/^(?:any|anywhere|a|my|somewhere|nearby|here|there|you)\b/.test(v))return all
  venue=v.trim();return ' . '})
 const counted=rest.replace(rx('\\b('+Object.keys(numbers).join('|')+')\\b'),k=>numbers[k])
 const amount=counted.match(/\b(\d+)\b(?! ?(?:st|nd|rd|th)\b)/)
 const quantity=amount?Number(amount[1]):undefined
 const relative=/\b(?:\d+|another|ek) (?:more|aur|extra)\b|\banother\b|\baur ek\b/.test(counted)?quantity||1:/\bdouble\b/.test(rest)?'double':undefined
 const gentle=/\b(?:mild|bland|non[ -]?spicy|no spice|less (?:spicy|teekha)|kam (?:mirch|teekha|spicy|masala)|(?:not|isn't|nahi)(?: too| very| so| that| much)? (?:spicy|teekha|hot)|(?:hate|dislike|without|avoid|can't handle|cannot handle)(?: \w+)? ?(?:spicy|spice|teekha)|teekha nahi)\b/.test(t)
 const hot=/\b(?:spicy|spicier|teekha|fiery|extra hot)\b/.test(t)&&!gentle
 const cuisine=cuisines.find(k=>rest.includes(k))
 const words=rest.split(/[^a-z]+/).map(singular).filter(isDishWord)
 const query=[...new Set(words)].join(' ')||undefined
 const count=Math.max(1,quantity??1)
 return {query,venue,cuisine,diet,exclude_allergens:[...avoid],dislike:ex.dislike,unknown:ex.unknown,quantity:count,counted:quantity!==undefined,relative,
  price,max_eta,min_spice:hot?4:undefined,max_spice:gentle?2:undefined,light:/\b(?:light|healthy|halka)\b/.test(rest),
  cheap:/\b(?:cheap|cheapest|lowest price|budget friendly)\b/.test(rest),best:/\b(?:best|top|highest)[ -]?(?:rated|rating)?\b/.test(rest),
  fast:/\b(?:fast|fastest|quick|quickest|quickly|jaldi|asap)\b/.test(rest),
  // Two dishes joined by a conjunction, each with its own quantity.
  parts:split(rest)}
}
function split(rest){
 const pieces=rest.split(/ and | aur | plus |,|&/).map(x=>{
  const q=[...new Set(x.split(/[^a-z]+/).map(singular).filter(isDishWord))].join(' ')
  const n=x.replace(rx('\\b('+Object.keys(numbers).join('|')+')\\b'),k=>numbers[k]).match(/\b(\d+)\b/)
  return {query:q,quantity:Math.max(1,Number(n?.[1]||1))}
 }).filter(x=>x.query)
 return pieces.length===2?pieces:undefined
}
export const signal=a=>!!(a.query||a.venue||a.price||a.cuisine||a.diet||a.min_spice||a.max_spice||a.light||a.cheap||a.best||a.fast||a.exclude_allergens.length||a.max_eta)

const affirm="(?:yes|yep|yeah|yup|sure|confirm(?:ed)?|ok|okay|haa?n?|ji|theek hai|thik hai|sahi hai|go ahead|go for it|proceed|do it|kar do|place (?:it|order|the order|my order)|order (?:it|now|kar do)|confirm (?:it|order|the order|my order)|book it|looks good|sounds good|perfect)"
const polite='(?:please|pls|now|genie|bhai)'
export const isYes=text=>rx('^(?:(?:'+affirm+'|'+polite+')[ ,.!👍]*)+$','').test(text.toLowerCase().trim())&&rx('\\b'+affirm+'\\b','').test(text.toLowerCase())

// Conversation commands that never need a catalogue search.
export function command(text){
 const t=normalise(text).replace(/[.!?]+$/,'').trim()
 if(isYes(t))return 'yes'
 if(/^(?:no|nope|nahi|edit|stop|wait|ruko|never ?mind|not now|leave it|rehne do|no thanks|no thank you)$/.test(t))return 'pause'
 if(/^(?:please )?(?:cancel|cancel kar(?: do)?)(?: (?:it|this|that|my order|the order|order|kar do|please))*$/.test(t)||/^order cancel(?: kar(?: do)?)?$/.test(t))return 'cancel'
 if(/^(?:track|status)\b|\bwhere(?:'s| is)?\b.*\b(?:order|food|delivery)\b|\border\b.*\b(?:kahan|status|kab)\b|\b(?:order|food) (?:arrive|reach|come)|^(?:when will|how long).*\b(?:order|food|arrive|reach|it)\b/.test(t)&&!/\b(?:show|find|under)\b/.test(t))return 'track'
 if(/^(?:please )?(?:clear|empty|reset)\b.*\b(?:cart|basket|bag|everything)\b|^(?:remove|delete) (?:everything|all(?: items)?)$|^start over$|\bcart (?:khali|saaf)\b/.test(t))return 'clear'
 if(/^(?:preview|checkout|check out|review(?: my)? (?:cart|order)|place (?:the |my )?order)$/.test(t))return 'preview'
 if(/\b(?:what(?:'s| is)?|show|view|see|dikhao|check)\b.*\b(?:my |the )?(?:cart|basket|bag|total)\b|^(?:cart|basket|total)$|\bcart (?:dikhao|mein kya)\b/.test(t))return 'cart'
 if(/^(?:order |get |repeat |the )*(?:my usual|usual|last order|same as last time)$/.test(t))return 'usual'
 if(/^(?:what else|anything else|something else|more options|show more|other options|next|aur dikhao|kuch aur|what else (?:do you have|is there)|show (?:me )?(?:more|others|other options))(?: (?:please|do you have|is there))*$/.test(t))return 'more'
 if(/^(?:add (?:it|that|this|the alternative|alternative)|use alternative|try that|take it|i'?ll take (?:it|that)|get (?:it|that))(?: please| to (?:my )?cart)?$/.test(t))return 'accept'
 if(/^(?:thanks|thank you|thank u|shukriya|dhanyavaad|great|nice|cool|awesome|bye)(?: \w+)?$/.test(t))return 'thanks'
 if(/^(?:help|what can you do|how does this work|who are you)$/.test(t))return 'help'
 if(/\b(?:change|update|edit|set)\b.*\b(?:address|allerg\w+|diet|profile|default budget|city)\b/.test(t))return 'profile'
}
export const isVague=text=>/^(?:(?:order|get|give me|i want|show me|bring|mujhe|kuch) )*(?:something(?: (?:nice|good|tasty|to eat))?|anything|food|khana|hi|hello|hey|namaste|hungry|i'?m hungry|i am hungry|bhook lagi hai|kuch bhi|kuch|lunch|dinner|breakfast|snacks?|surprise me|whatever|your choice)$/.test(normalise(text).replace(/[.!?]+$/,''))
export const isMeal=text=>/\b(?:breakfast|brunch|lunch|dinner|snacks?|nashta)\b/.test(normalise(text))
const ordinals={first:0,pehla:0,'1st':0,second:1,doosra:1,dusra:1,'2nd':1,third:2,teesra:2,'3rd':2,fourth:3,'4th':3}
// Position in a numbered list: "2", "the second one", "add the first", "option 3", "last one".
export function position(text,length){
 const t=normalise(text).replace(/[.!?]+$/,'').replace(/^(?:i'?ll take|i want|add|order|get|take|pick|choose|show)(?: me)? /,'').replace(/^(?:the|option|number|no\.?|item|#) ?/,'').replace(/ (?:one|wala|please|option)$/g,'')
 const i=t==='last'?length-1:Object.hasOwn(ordinals,t)?ordinals[t]:/^\d$/.test(t)?t-1:-1
 return i>=0&&i<length?i:-1
}
export const cityIn=text=>Object.keys(cities).find(k=>rx('\\b(?:in|to|at) '+k.toLowerCase()+'\\b','').test(text.toLowerCase()))
