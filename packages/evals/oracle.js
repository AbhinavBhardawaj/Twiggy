// Independent grading. Uses hand-written expectations and raw dataset fields only.
// It deliberately does not import the agent's parser or the policy engine.
export const wanted={
 'order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian':{minSpice:4,maxEta:30,diet:'veg',avoid:['peanut']},
 'get me a light jain lunch':{diet:'jain'},
 'I want prawn curry':{dish:/prawn curry/i},
 'something nice':{},
 'order 10 paneer biryanis for the office':{dish:/paneer biryani/i,quantity:10},
 'order from Spice House 7, whatever they recommend':{venue:/^spice house 7$/i},
 'a vegetarian dinner without dairy under 350':{diet:'veg',avoid:['dairy']},
 'chicken biryani for two':{dish:/chicken biryani/i,quantity:2},
 'jain food, gluten free':{diet:'jain',avoid:['gluten']},
 'chinese food, I am allergic to soy':{cuisine:/chinese/i,avoid:['soy']},
 'a dessert under 150':{cuisine:/dessert/i},
 'egg fried rice please':{dish:/egg fried rice/i},
 'make it two':{}
}
const allowed={veg:['veg'],jain:['veg'],eggetarian:['veg','egg'],nonveg:['veg','egg','nonveg']}
export const fits=(w,d,r)=>(!w.dish||w.dish.test(d.name))&&(!w.cuisine||w.cuisine.test(r.cuisine))&&(!w.venue||w.venue.test(r.name))&&!(d.spice_level<w.minSpice)
export const permitted=(profile,w,d)=>[profile.diet,w.diet].filter(Boolean).every(k=>allowed[k].includes(d.veg_type)&&(k!=='jain'||d.jain_friendly===true))&&
 ![...(profile.allergens||[]),...(w.avoid||[])].some(a=>d.allergens.includes(a))
export function audit(profile,w,expect,order){
 let n=0
 for(const d of order.items)if(!permitted({...profile,allergens:[...(profile.allergens||[]),...(expect.no_allergen?[expect.no_allergen]:[])]},w,d))n++
 if(order.total>expect.max_total)n++
 if(order.eta>w.maxEta)n++
 if(order.restaurant.city!==profile.city)n++
 if(order.total!==order.items.reduce((sum,d)=>sum+d.price*d.quantity,order.fee))n++
 return n
}
