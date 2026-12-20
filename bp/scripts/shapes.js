const table=[["base_top", 0, "none"], ["base_top", 1, "none"], ["base_top", 2, "none"], ["base_top", 3, "none"], ["base_top", 4, "none"], ["base_top", 5, "none"], ["base_top", 6, "none"], ["base_top", 7, "none"], ["base_top", 8, "none"], ["base_top", 9, "none"], ["base_top", 10, "none"], ["base_top", 11, "none"], ["base_top", 12, "none"], ["base_top", 13, "none"], ["base_top", 14, "none"], ["base_top", 15, "none"], ["base", 0, "none"], ["base", 1, "none"], ["base", 2, "none"], ["base", 3, "none"], ["base", 4, "none"], ["base", 5, "none"], ["base", 6, "none"], ["base", 7, "none"], ["base", 8, "none"], ["base", 9, "none"], ["base", 10, "none"], ["base", 11, "none"], ["base", 12, "none"], ["base", 13, "none"], ["base", 14, "none"], ["base", 15, "none"], ["shaft", 0, "none"], ["shaft", 1, "none"], ["shaft", 2, "none"], ["shaft", 3, "none"], ["shaft", 4, "none"], ["shaft", 5, "none"], ["shaft", 6, "none"], ["shaft", 7, "none"], ["shaft", 8, "none"], ["shaft", 9, "none"], ["shaft", 10, "none"], ["shaft", 11, "none"], ["shaft", 12, "none"], ["shaft", 13, "none"], ["shaft", 14, "none"], ["shaft", 15, "none"], ["top", 0, "none"], ["top", 1, "none"], ["top", 2, "none"], ["top", 3, "none"], ["top", 4, "none"], ["top", 5, "none"], ["top", 6, "none"], ["top", 7, "none"], ["top", 8, "none"], ["top", 9, "none"], ["top", 10, "none"], ["top", 11, "none"], ["top", 12, "none"], ["top", 13, "none"], ["top", 14, "none"], ["top", 15, "none"], ["arm", 0, "none"], ["arm", 1, "none"], ["arm", 2, "none"], ["arm", 3, "none"], ["arm", 4, "none"], ["arm", 5, "none"], ["arm", 6, "none"], ["arm", 7, "none"], ["arm", 8, "none"], ["arm", 9, "none"], ["arm", 10, "none"], ["arm", 11, "none"], ["arm", 12, "none"], ["arm", 13, "none"], ["arm", 14, "none"], ["arm", 15, "none"], ["arm", 1, "thin"], ["arm", 2, "thin"], ["arm", 4, "thin"], ["arm", 5, "step_neg"], ["arm", 5, "step_pos"], ["arm", 8, "thin"], ["arm", 10, "step_neg"], ["arm", 10, "step_pos"], ["arm", 5, "start_neg"], ["arm", 5, "start_pos"], ["arm", 10, "start_neg"], ["arm", 10, "start_pos"], ["shaft", 1, "rooted_short"], ["top", 1, "rooted_short"], ["base", 1, "rooted_short"], ["base_top", 1, "rooted_short"], ["arm", 1, "rooted_short"], ["shaft", 2, "rooted_short"], ["top", 2, "rooted_short"], ["base", 2, "rooted_short"], ["base_top", 2, "rooted_short"], ["arm", 2, "rooted_short"], ["shaft", 4, "rooted_short"], ["top", 4, "rooted_short"], ["base", 4, "rooted_short"], ["base_top", 4, "rooted_short"], ["arm", 4, "rooted_short"], ["shaft", 8, "rooted_short"], ["top", 8, "rooted_short"], ["base", 8, "rooted_short"], ["base_top", 8, "rooted_short"], ["arm", 8, "rooted_short"], ["arm", 10, "rooted_short"], ["arm", 5, "rooted_short"], ["arm", 5, "thin"], ["arm", 10, "thin"], ["arm", 5, "neck_neg"], ["arm", 5, "neck_pos"], ["arm", 10, "neck_neg"], ["arm", 10, "neck_pos"]];
const group='ct:rod_group',index='ct:rod_index';
const lookup=new Map(table.map((v,i)=>[v.join('/'),i]));
export function readShape(p,k){
 const g=p?.getState(group);
 if(g===undefined)return p?.getState(k);
 const v=table[g*15+p.getState(index)]??table[0];
 return k==='ct:pole_profile'?v[0]:k==='ct:pole_links'?v[1]:k==='ct:arm_taper'?v[2]:p.getState(k);
}
export function shape(a,n,t){
 const i=lookup.get(a+'/'+n+'/'+t)??lookup.get(a+'/'+n+'/none')??0;
 return {[group]:Math.floor(i/15),[index]:i%15};
}
export function updateShape(p,a,n,t){
 const v=shape(a,n,t);
 if(p.getState(group)!==v[group])p=p.withState(group,v[group]);
 if(p.getState(index)!==v[index])p=p.withState(index,v[index]);
 return p;
}
const busTable=[0,1,2,3,4,5,6,7,8,9,10,11,0,1,2,3,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,36,37,38,39,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,52,53,54,55,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,68,69,70,71,80,81,82,83];
const busReverse=[["red",0,0],["red",0,1],["red",0,2],["red",0,3],["red",1,0],["red",1,1],["red",1,2],["red",1,3],["red",2,0],["red",2,1],["red",2,2],["red",2,3],["red",4,0],["red",4,1],["red",4,2],["red",4,3],["yellow",0,0],["yellow",0,1],["yellow",0,2],["yellow",0,3],["yellow",1,0],["yellow",1,1],["yellow",1,2],["yellow",1,3],["yellow",2,0],["yellow",2,1],["yellow",2,2],["yellow",2,3],["yellow",3,0],["yellow",3,1],["yellow",3,2],["yellow",3,3],["yellow",4,0],["yellow",4,1],["yellow",4,2],["yellow",4,3],["green",0,0],["green",0,1],["green",0,2],["green",0,3],["green",1,0],["green",1,1],["green",1,2],["green",1,3],["green",2,0],["green",2,1],["green",2,2],["green",2,3],["green",4,0],["green",4,1],["green",4,2],["green",4,3],["dark",0,0],["dark",0,1],["dark",0,2],["dark",0,3],["dark",1,0],["dark",1,1],["dark",1,2],["dark",1,3],["dark",2,0],["dark",2,1],["dark",2,2],["dark",2,3],["dark",4,0],["dark",4,1],["dark",4,2],["dark",4,3],["green_flash_off",0,0],["green_flash_off",0,1],["green_flash_off",0,2],["green_flash_off",0,3],["green_flash_off",1,0],["green_flash_off",1,1],["green_flash_off",1,2],["green_flash_off",1,3],["green_flash_off",2,0],["green_flash_off",2,1],["green_flash_off",2,2],["green_flash_off",2,3],["green_flash_off",4,0],["green_flash_off",4,1],["green_flash_off",4,2],["green_flash_off",4,3]];

const busAspects=['red','yellow','green','dark','green_flash_off'];
export function busState(p){
 const bank=p?.getState('ct:bus_display_bank'),slot=p?.getState('ct:bus_display_slot');
 return Number.isInteger(bank)&&Number.isInteger(slot)?busReverse[bank*12+slot]:undefined;
}
export function busSymbol(p){
 const t=busState(p);if(!t)return undefined;
 return ['round','straight','left','priority_round',t[2]<2?'right':'uturn'][t[1]];
}
export function setBus(p,s,o,aspect){
 const bank=p.getState('ct:bus_display_bank');
 if(bank===undefined)return p;
 return applyBus(p,busFields(s,o,aspect??busState(p)?.[0]??'red'));
}
export function busFields(s,o,aspect){
 let glyph=['round','straight','left','priority_round','right','uturn'].indexOf(s);
 if(glyph<0)glyph=0;
 const overlay=glyph===4?Number(o.includes('u')):glyph===5?2+Number(o.includes('r')):Math.max(0,['base','r','u','ru'].indexOf(o));
 const color=Math.max(0,busAspects.indexOf(aspect));
 const code=busTable[color*20+Math.min(glyph,4)*4+overlay];
 return {'ct:bus_display_bank':Math.floor(code/12),'ct:bus_display_slot':code%12};
}
export function applyBus(p,fields){
 for(const [k,v] of Object.entries(fields))if(p.getState(k)!==v)p=p.withState(k,v);
 return p;
}
