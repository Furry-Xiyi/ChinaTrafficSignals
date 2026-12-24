import {OPTICS} from './optic-data.js';
import {POINT_COLORS} from './point-colors.js';
import {createPointProxy,POINT_IDS,OPPOSITE} from './point-proxy.js';
import {busState} from './shapes.js';
import {PORTABLE_POINT_COLORS} from './portable-point-colors.js';
let points;
export function registerPointProxy(registry){registry.registerCustomComponent('ct:signal_point_lifetime',{onTick:({block})=>points?.validate(block)});}
const OWNER='ct:optic_owner',READY='ct:optic_ready',CODE='ct:optic_code';
const modeKey='ct:optic_mode';
const rotations={north:0,east:90,south:180,west:-90};
const ownedTypes=new Set(Object.values(OPTICS).map(d=>d.entity));
const active=new Map();
let installed=false;
const key=b=>b.dimension.id+'|'+b.x+','+b.y+','+b.z;
const removes=e=>{try{if(e?.isValid)e.remove()}catch{}};
const pos=b=>({x:b.x+.5,y:b.y,z:b.z+.5});
function entry(b){
 const d=OPTICS[b?.typeId];return d?{d,id:key(b)}:undefined;
}
export function clearOptic(id){
 const e=active.get(id);active.delete(id);removes(e?.entity);points?.clearOwner(id);
}
export function readOptic(b,k){
 const z=entry(b);
 if(!z)return b?.permutation.getState(k);
 if(!z.d.dynamic.includes(k))return b.permutation.getState(k);
 const row=active.get(z.id);
 if(row?.type===b.typeId)return row.fields[k];
 return b.permutation.getState(modeKey)===0?z.d.idle[k]:undefined;
}
export function opticalView(b){
 return {getState:k=>readOptic(b,k)};
}
export function hasOptic(b){return !!entry(b)}
function updateBlock(b,perm){
 try{const now=b.permutation;if(perm!==now&&!(typeof now.matches==='function'&&now.matches(b.typeId,perm.getAllStates())))b.setPermutation(perm)}catch{return false}
 return true;
}
function withM(p,n){return p.getState(modeKey)===n?p:p.withState(modeKey,n)}
function paintOpticCore(b,states,keep=true,before=b.permutation){
 const z=entry(b);if(!z){let p=before;for(const [k,v]of Object.entries(states))if(p.getState(k)!==v)p=p.withState(k,v);if(p!==before)b.setPermutation(p);return p}
 const {d,id}=z;
 let previous=active.get(id),perm=before;
 if(previous?.type!==b.typeId){clearOptic(id);previous=undefined}
 const fields={...d.idle,...previous?.fields};
 for(const [k,v]of Object.entries(states)){
  if(d.dynamic.includes(k))fields[k]=v;
  else if(d.static.includes(k)&&perm.getState(k)!==v)perm=perm.withState(k,v);
 }
 const signature=()=>[...d.static.map(k=>perm.getState(k)),...d.dynamic.map(k=>fields[k])].join('\x1f');
 let r=d.table[signature()];
 if(!r){Object.assign(fields,d.idle);r=d.table[signature()]}
 if(!r){clearOptic(id);perm=withM(perm,0);updateBlock(b,perm);return perm}
 const [code,mode]=r,face=perm.getState('minecraft:cardinal_direction')??'south',anchor=face,rotation=rotations[face];
 if(mode===0){
  perm=withM(perm,0);updateBlock(b,perm);
  if(!keep){clearOptic(id);return perm}
  if(previous?.entity?.isValid){if(keep){
   try{if(!previous.hidden)previous.entity.setProperty(READY,false);active.set(id,{...previous,fields,hidden:true,mode:0});}catch{clearOptic(id)}
  }else clearOptic(id);}
  else if(keep)active.set(id,{type:b.typeId,fields,mode:0,hidden:true});
  return perm;
 }
 // Dark or unpowered unbound lamps remain the actual dark base geometry,
 // never create a permanent entity to represent an idle arrow.
 if(!keep){clearOptic(id);perm=withM(perm,0);updateBlock(b,perm);return perm}
 if(!Number.isFinite(rotation)){clearOptic(id);perm=withM(perm,0);updateBlock(b,perm);return perm}
 let entity=previous?.entity,created=false;
 if(entity?.isValid&&previous.code===code&&previous.mode===mode&&previous.anchor===anchor&&!previous.hidden){
  perm=withM(perm,mode);updateBlock(b,perm);previous.fields=fields;return perm;
 }
 try{
  if(!entity?.isValid){
   const p=pos(b);
   const found=b.dimension.getEntities({type:d.entity,location:p,maxDistance:.25}).filter(e=>e.isValid&&e.getDynamicProperty(OWNER)===id);
   entity=found.shift();
   if(!entity){entity=b.dimension.spawnEntity(d.entity,p,{initialRotation:rotation});created=true}
   else entity.teleport(p,{dimension:b.dimension,rotation:{x:0,y:rotation},keepVelocity:false});
   for(const e of found)removes(e);
   entity.setDynamicProperty(OWNER,id);entity.setProperty(READY,false);
  }else if(previous.anchor!==anchor){
   entity.setProperty(READY,false);
   entity.teleport(pos(b),{dimension:b.dimension,rotation:{x:0,y:rotation},keepVelocity:false});
  }
  if(entity.getProperty(CODE)!==code)entity.setProperty(CODE,code);
  // No stacking: active shell drops the exact face subset rendered by the
  // entity. On failure retain/recover the complete dark block.
  perm=withM(perm,mode);
  if(!updateBlock(b,perm))throw Error('optic mode update failed');
  if(created||previous?.hidden||previous?.anchor!==anchor||entity.getProperty(READY)!==true)entity.setProperty(READY,true);
  active.set(id,{type:b.typeId,fields,code,mode,anchor,entity,hidden:false});
  return perm;
 }catch{
  removes(entity);active.delete(id);
  try{perm=withM(b.permutation,0);updateBlock(b,perm)}catch{}
  return perm;
 }
}
export function paintOptic(b,states,keep=true,before=b.permutation){
 const result=paintOpticCore(b,states,keep,before);if(!points||!entry(b))return result;
 try{const row=active.get(key(b)),face=result.getState("minecraft:cardinal_direction"),mode=result.getState(modeKey),wanted={};if(keep&&row&&face&&OPPOSITE[face]){const fields=row.fields??{},aspect=fields["ct:aspect"]; if(b.typeId==="ct:lane_double"||b.typeId==="ct:trim_lane_double"){
 // Source geometry face_a faces cardinal front and face_b the opposite physical face.
 const a=fields["ct:lane_a"],c=fields["ct:lane_b"];if(POINT_IDS[a])wanted[face]=a;if(POINT_IDS[c])wanted[OPPOSITE[face]]=c;
 }else if(mode){let color=POINT_COLORS[b.typeId]?.[row.code];const bus=busState({getState:k=>fields[k]});if(bus){if(POINT_IDS[bus[0]])color=bus[0];else if(bus[0]==="dark")color=undefined;}
 else if(aspect==="yellow_flash_rows")color="yellow";
 else if(aspect==="dark"||aspect==="green_flash_off"||aspect==="off")color=undefined;
 else if(POINT_IDS[aspect]){if(color||mode===2&&result.getState("ct:countdown_fitted")!==false)color=aspect;}
 if(POINT_IDS[color])wanted[face]=color;}}
 points.sync(b,wanted,"main",mode);}catch{}
 return result;
}
export function installOptics(world,system,permutation){
 if(permutation)points=createPointProxy((id,states)=>permutation.resolve(id,states),()=>system.currentTick,(dim,base,face)=>{try{const e=dim.getEntities({type:"ct:portable_optics",location:{x:base.x+.5,y:base.y,z:base.z+.5},maxDistance:.2}).find(e=>e.isValid);if(!e)return null;const m=e.getProperty("ct:pt_"+face),n=e.getProperty("ct:pt_phase"),r=e.getProperty("ct:pt_right");return PORTABLE_POINT_COLORS[face]?.[m*180+n*10+r]??null;}catch{return null;}});
 if(installed)return;installed=true;
 world.afterEvents.entityLoad?.subscribe(({entity})=>{
  if(!ownedTypes.has(entity.typeId))return;
  system.runTimeout(()=>{
   try{
    if(!entity.isValid)return;
    const id=entity.getDynamicProperty(OWNER),row=active.get(id);
    if(!row||row.entity?.id!==entity.id)entity.remove();
   }catch{}
  },20);
 });
}
