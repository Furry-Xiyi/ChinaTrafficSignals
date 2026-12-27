// Encode the five standard profile families and their special arm/root cases
// directly. The 120 native storage codes stay identical to the former table.
const profiles=['base_top','base','shaft','top','arm'];
const roots=['shaft','top','base','base_top','arm'];
const group='ct:rod_group',index='ct:rod_index';
function decodeRod(i){
 if(!Number.isInteger(i)||i<0||i>119)i=0;
 if(i<80)return [profiles[i>>4],i&15,'none'];
 if(i<92){
  if(i<88){
   if(i<83)return ['arm',1<<(i-80),'thin'];
   if(i===85)return ['arm',8,'thin'];
   const pos=i<85?i-83:i-86;
   return ['arm',i<85?5:10,pos?'step_pos':'step_neg'];
  }
  return ['arm',i<90?5:10,(i&1)?'start_pos':'start_neg'];
 }
 if(i<112){const a=i-92;return [roots[a%5],1<<Math.floor(a/5),'rooted_short'];}
 if(i<114)return ['arm',i===112?10:5,'rooted_short'];
 if(i<116)return ['arm',i===114?5:10,'thin'];
 return ['arm',i<118?5:10,(i&1)?'neck_pos':'neck_neg'];
}
function rodCode(a,n,t){
 const p=profiles.indexOf(String(a)),v=Number(n);
 if(p<0||!Number.isInteger(v)||v<0||v>15||String(v)!==String(n))return 0;
 const flat=16*p+v;
 if(t==='rooted_short'){
  const power=[1,2,4,8].indexOf(v);
  if(power>=0)return 92+power*5+roots.indexOf(a);
  if(a==='arm'&&(v===5||v===10))return v===10?112:113;
 }
 if(a==='arm'){
  if(t==='thin'){
   if(v===1||v===2||v===4)return 80+Math.log2(v);
   if(v===8)return 85;
   if(v===5||v===10)return v===5?114:115;
  }
  if(v===5||v===10){
   const slot=v===5?0:2;
   if(t==='step_neg'||t==='step_pos')return (v===5?83:86)+Number(t==='step_pos');
   if(t==='start_neg'||t==='start_pos')return 88+slot+Number(t==='start_pos');
   if(t==='neck_neg'||t==='neck_pos')return 116+slot+Number(t==='neck_pos');
  }
 }
 return flat;
}
export function readShape(p,k){
 const g=p?.getState(group);
 if(g===undefined)return p?.getState(k);
 const v=decodeRod(g*15+p.getState(index));
 return k==='ct:pole_profile'?v[0]:k==='ct:pole_links'?v[1]:k==='ct:arm_taper'?v[2]:p.getState(k);
}
export function shape(a,n,t){
 const i=rodCode(a,n,t);
 return {[group]:Math.floor(i/15),[index]:i%15};
}
export function updateShape(p,a,n,t){
 const v=shape(a,n,t);
 if(p.getState(group)!==v[group])p=p.withState(group,v[group]);
 if(p.getState(index)!==v[index])p=p.withState(index,v[index]);
 return p;
}
// Yellow admits five glyph families; all other aspects admit four.
const busAspects=['red','yellow','green','dark','green_flash_off'];
function decodeBus(i){
 if(!Number.isInteger(i)||i<0||i>=84)return undefined;
 let c,slot;
 if(i<16){c=0;slot=i;}
 else if(i<36){c=1;slot=i-16;}
 else{c=2+Math.floor((i-36)/16);slot=(i-36)%16;}
 let glyph=slot>>2;if(c!==1&&glyph===3)glyph=4;
 return [busAspects[c],glyph,slot&3];
}
export function busState(p){
 const bank=p?.getState('ct:bus_display_bank'),slot=p?.getState('ct:bus_display_slot');
 return Number.isInteger(bank)&&Number.isInteger(slot)?decodeBus(bank*12+slot):undefined;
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
 let g=Math.min(glyph,4);
 if(color!==1){if(g===3)g=0;else if(g===4)g=3;}
 const offset=color===0?0:color===1?16:36+(color-2)*16;
 const code=offset+g*4+overlay;
 return {'ct:bus_display_bank':Math.floor(code/12),'ct:bus_display_slot':code%12};
}
export function applyBus(p,fields){
 for(const [k,v] of Object.entries(fields))if(p.getState(k)!==v)p=p.withState(k,v);
 return p;
}
