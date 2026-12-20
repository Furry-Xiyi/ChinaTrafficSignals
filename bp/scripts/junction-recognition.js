import {getSignalDirection,isLamp,isMotorSignal,signalKind,TRAM_SIGNAL} from './logic.js';

const faces=['north','south','east','west'];
const turns=['left','right','uturn'];
const byId=([a],[b])=>a<b?-1:a>b?1:0;

// Trust the native lamps' current faces, never the wrench selection order,
// controller location or orientation of accessories.
export function recognizeSelection(entries){
 const rows=[...entries].sort(byId),dedup=new Map(rows);
 const junction=new Map();
 for(const face of faces)junction.set(face,{face,ids:[],through:[],turns:{left:[],right:[],uturn:[]}});
 const verified=new Set();
 for(const [id,lamp] of dedup){
  if(!lamp||!junction.has(lamp.mountFacing))continue;
  const motor=isMotorSignal(lamp.type),kind=signalKind(lamp.type);
  if(!motor&&!['ct:pedestrian','ct:bicycle','ct:motor_bus',TRAM_SIGNAL].includes(kind))continue;
  verified.add(lamp.mountFacing);
  if(!motor)continue;
  const approach=junction.get(lamp.mountFacing),glyph=getSignalDirection(lamp);
  if(glyph==='round'||glyph==='straight')approach.through.push(id);
  else if(turns.includes(glyph))approach.turns[glyph].push(id);

 }
 const unresolved=[];
 for(const [id,lamp] of dedup){
  if(isLamp(lamp?.type)&&verified.has(lamp.mountFacing))junction.get(lamp.mountFacing).ids.push(id);
  else unresolved.push(id);
 }
 const approaches=[...junction.values()].filter(a=>verified.has(a.face));
 const kind=approaches.length===4?'four':approaches.length===3?'three':'partial';
 return {kind,approaches,unresolved};
}

const movement=lamp=>{
 const glyph=getSignalDirection(lamp);
 if(glyph)return glyph==='round'?'straight':glyph;
 if(lamp.type==='ct:pedestrian')return 'straight';
 if(lamp.type==='ct:bicycle'||lamp.type==='ct:bicycle_horizontal')return lamp.bicycleDirection??'straight';
 return null;
};
// Registry uses physical face, while already assigned groups stay intact.
export function recognizeAddition(selected, bound){
 const additions=new Map(selected),existing=new Map(bound);
 const combined=recognizeSelection([...existing,...additions]);
 const batches=[];
 for(const {face,ids} of combined.approaches){
  const candidates=ids.map(id=>existing.get(id)).filter(l=>isMotorSignal(l?.type)&&l.group);
  const types=new Map();
  for(const l of candidates){
   const m=movement(l);if(!types.has(m))types.set(m,new Set());types.get(m).add(l.group);
  }
  const onFace=new Set(candidates.map(l=>l.group)), pending=new Map();
  for(const id of ids){
   const l=additions.get(id);if(!l)continue;
   const matched=types.get(movement(l));
   const group=onFace.size===1?[...onFace][0]:matched?.size===1?[...matched][0]:null;
   if(!pending.has(group))pending.set(group,[]);pending.get(group).push(id);
  }
  for(const [group,ids] of pending)batches.push({face,group,ids});
 }
 return {...combined,batches,supplement:existing.size>0,unresolved:combined.unresolved.filter(id=>additions.has(id))};
}
