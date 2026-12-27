// Original top-down food illustrations. Static markup only, never catalogue text.
const plate=(rim,inner)=>'<circle cx="60" cy="60" r="50" fill="#0a1730"/><circle cx="60" cy="57" r="48" fill="'+rim+'"/><circle cx="60" cy="57" r="38" fill="'+inner+'"/>'
const leaf=(x,y,r=0)=>'<path transform="translate('+x+' '+y+') rotate('+r+')" d="M0 0q5-8 12-6 0 8-12 6Z" fill="#8ee04b"/>'
const dots=(list,color,r=2)=>list.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+color+'"/>').join('')
const art={
 dosa:plate('#dfe8f5','#c7d6ec')+'<path d="M24 66 88 36q8-1 7 7L34 78q-10 2-10-12Z" fill="#d98a35"/><path d="M27 66 88 38" stroke="#f3bb6b" stroke-width="5" stroke-linecap="round"/><circle cx="76" cy="75" r="10" fill="#f4f7ff"/><circle cx="76" cy="75" r="7" fill="#e8553d"/><circle cx="54" cy="83" r="8" fill="#f4f7ff"/><circle cx="54" cy="83" r="5.5" fill="#a5cf6d"/>',
 idli:plate('#dfe8f5','#c7d6ec')+'<ellipse cx="48" cy="48" rx="16" ry="14" fill="#fff"/><ellipse cx="74" cy="54" rx="15" ry="14" fill="#f6f1e4"/><ellipse cx="53" cy="72" rx="15" ry="13" fill="#fdfaf2"/><circle cx="78" cy="76" r="11" fill="#7d4a22"/><circle cx="78" cy="76" r="8.500" fill="#e58a2f"/>'+leaf(75,77),
 rice:plate('#3b5f8f','#f1c053')+'<path d="M29 63q3-27 31-29 29 2 31 29-9 23-31 24-23-2-31-24Z" fill="#f7d680"/>'+dots([[42,52],[50,68],[64,46],[72,66],[58,58],[80,55],[46,76],[68,78]],'#e08a2a',2.6)+'<path d="M52 46q10-6 16 2-4 9-13 6Z" fill="#a34d23"/><path d="M61 68q10-5 14 3-5 7-13 3Z" fill="#8b3d1c"/>'+leaf(40,62,-20)+leaf(70,42,20),
 curry:plate('#4a709f','#c94f24')+'<path d="M27 58q8-22 33-24 27 3 32 24-6 26-32 28-28-3-33-28Z" fill="#e2702d"/><path d="M36 60q12-16 26-6t26-4" stroke="#ffd9a3" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="42" y="64" width="13" height="11" rx="3" fill="#fff1d2"/><rect x="65" y="62" width="13" height="11" rx="3" fill="#fbe5bd"/><rect x="55" y="42" width="12" height="10" rx="3" fill="#fff1d2"/>'+leaf(44,48,10)+leaf(71,80,-15),
 noodles:plate('#b23a34','#f0b04d')+'<g fill="none" stroke="#ffdf96" stroke-width="4" stroke-linecap="round"><path d="M31 52q15-14 29 0t29 0"/><path d="M29 63q15-14 31 0t31 0"/><path d="M34 74q13-12 26 0t26 0"/><path d="M43 43q9-9 18 0t18 0"/></g><path d="m46 58 10 4M68 47l8 6M62 72l10-3" stroke="#e8553d" stroke-width="4" stroke-linecap="round"/>'+leaf(38,70)+leaf(74,66,-20),
 dessert:plate('#e9dff5','#d9c9ee')+'<circle cx="48" cy="52" r="14" fill="#a7552b"/><circle cx="73" cy="54" r="14" fill="#94461f"/><circle cx="59" cy="74" r="14" fill="#b3612f"/><g fill="#ffe2b8" opacity=".75"><ellipse cx="44" cy="46" rx="5" ry="3"/><ellipse cx="69" cy="48" rx="5" ry="3"/><ellipse cx="55" cy="68" rx="5" ry="3"/></g>'+dots([[52,58],[77,62],[63,80],[60,63]],'#a1fa58',2.4),
 salad:plate('#dff0dc','#79b34a')+'<path d="M30 58q6-22 30-22t30 22q-8 26-30 26T30 58Z" fill="#96cf5b"/>'+leaf(36,60,-30)+leaf(66,46,30)+leaf(50,78,10)+'<circle cx="50" cy="52" r="8" fill="#ff756d"/><circle cx="50" cy="52" r="5" fill="#ffb3a8"/><circle cx="72" cy="68" r="8" fill="#ff756d"/><circle cx="72" cy="68" r="5" fill="#ffb3a8"/><rect x="60" y="54" width="11" height="9" rx="2" fill="#fff5dd"/><rect x="42" y="66" width="11" height="9" rx="2" fill="#fff5dd"/>',
 snack:plate('#dfe8f5','#c7d6ec')+'<path d="M33 58a27 24 0 0 1 54 0Z" fill="#dd9340"/><path d="M33 72h54q-2 12-14 12H47q-12 0-14-12Z" fill="#c97b2d"/><rect x="31" y="58" width="58" height="7" rx="3.500" fill="#7fbf45"/><rect x="33" y="64" width="54" height="9" rx="4" fill="#8f4a1f"/><path d="M45 47q4-5 9-5" stroke="#ffd18d" stroke-width="4" stroke-linecap="round" fill="none"/>',
 bread:plate('#dfe8f5','#c7d6ec')+'<circle cx="54" cy="57" r="27" fill="#e0a65a"/><circle cx="54" cy="57" r="22" fill="#edc07f"/>'+dots([[46,48],[62,52],[50,66],[64,68],[40,60]],'#b26e2c',3)+'<circle cx="80" cy="74" r="13" fill="#7d4a22"/><circle cx="80" cy="74" r="10" fill="#b8622a"/>'+leaf(76,75)
}
const rules=[[/dosa|upma/,'dosa'],[/idli|vada$|medu/,'idli'],[/noodle/,'noodles'],[/biryani|rice|khichdi/,'rice'],[/salad|sprouts|quinoa/,'salad'],
 [/rasmalai|gulab|custard|brownie|chikki|dessert/,'dessert'],[/paratha|bhature|thali|naan/,'bread'],[/pav|dabeli|roll|puri|chaat/,'snack']]
export function picture(name='',size=''){
 const n=name.toLowerCase().replace(/ \(.*/,''),key=rules.find(([r])=>r.test(n))?.[1]||'curry'
 const el=document.createElement('span')
 el.className='art '+size
 el.innerHTML='<svg viewBox="0 0 120 120" aria-hidden="true">'+art[key]+'</svg>'
 return el
}
