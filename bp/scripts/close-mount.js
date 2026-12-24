import {frameKind,lampType,framed,frameColor} from './signal-frames.js';
import {readShape,updateShape,shape,setBus,busSymbol} from './shapes.js';
import {armBackFit} from './arm-fit.js';
import {MOUNT_HIT,hitProfile,encodeHitProfiles,mountHitIndex} from './mount-hitboxes.js';
export const CLOSE_MOUNT='ct:close_mount';
export const MOUNT_FACE='minecraft:cardinal_direction';
export const MOUNT_AXIS='ct:rod_axis';

export const MOUNT_POSE='ct:mount_slot';
export const MOUNTED_HEADS={
 motor:'ct:mounted_motor',bicycle:'ct:mounted_bicycle',pedestrian:'ct:mounted_pedestrian',motor_bus:'ct:mounted_motor_bus'
};
const nativeKinds=Object.fromEntries(Object.entries(MOUNTED_HEADS).map(([base,id])=>[id,'ct:'+base]));
export const mountedKind=type=>nativeKinds[type]??type;
export const isMountedSignal=type=>!!nativeKinds[type];
const DIGITS={
 'ct:mounted_motor':'ct:mount_digit_motor','ct:mounted_bicycle':'ct:mount_digit_bicycle','ct:mounted_pedestrian':'ct:mount_digit_pedestrian'
};
export const isMountDigit=type=>Object.values(DIGITS).includes(type);
const above=p=>({...p,y:p.y+1});
function mountedSpec(type){
 const base=/^ct:motor_(round|straight|left|right|uturn)$/.test(type)?'motor':type?.slice(3);
 return {native:MOUNTED_HEADS[base],direction:base==='motor'?(type.slice(9)||'round'):null};
}
const STORE='ct:close_mount/', VOID='ct:close_mount_digit_reset/';
const faceVectors={north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]};
const poles=new Set(['ct:pole','ct:pole_base','ct:pole_cap','ct:pole_slope_foot']);
const crossbars=new Set(['ct:arm','ct:arm_joint','ct:arm_end']);
const str=(p)=>p.x+','+p.y+','+p.z;
const key=(d,p)=>d+'|'+str(p);
const loc=b=>({x:b.x,y:b.y,z:b.z});
const step=(p,x,z)=>({x:p.x+x,y:p.y,z:p.z+z});
export function mountCells(p,face){
 const n=faceVectors[face];if(!n)return null;
 const [x,z]=n,a=step(p,x,z);
 return {rear:step(p,-x,-z),slots:[step(p,-z,x),step(p,z,-x)],legacy:[a,step(a,z,-x)]};
}
export const rodAxis=(value)=>{
 const type=typeof value==='string'?value:value?.typeId;
 const profile=readShape(value?.permutation,'ct:pole_profile');
 if((poles.has(type)||crossbars.has(type)||type==='ct:pole_slope_foot')&&profile)
  return profile==='arm'?'crossbar':'upright';
 return poles.has(type)?'upright':crossbars.has(type)?'crossbar':null;
};
export const isMountSignal=type=>!!mountedSpec(frameKind(type)).native;
export const mountPose=(index,count)=>count===2?(index?'pair_right':'pair_left'):(index?'single_right':'single_left');

export function createCloseMount({world,BlockPermutation,readBlock,occupied=()=>false,notify=()=>{},onDemount=()=>{},onRelocate=()=>{}}){
 const mounts=new Map(),mounted=new Map(),retired=new Map();
 // Native event path is O(1) by owner, with a sparse round-robin audit for
 // command replacements, explosions, unloaded chunks and legacy records.
 const dirty=new Set(),buckets=Array.from({length:16},()=>new Set()),retiredBuckets=Array.from({length:16},()=>new Set());
 let auditCursor=0;
 const bucket=id=>{let n=0;for(let i=0;i<id.length;i++)n=(Math.imul(31,n)+id.charCodeAt(i))|0;return (n>>>0)%buckets.length;};
 const touch=(d,p)=>{const k=key(d,p),owner=mounts.has(k)?k:mounted.get(k);if(owner)dirty.add(owner);};
 const retire=(id,r)=>{retired.set(id,r);retiredBuckets[bucket(id)].add(id);};
 const forgetRetired=id=>{retired.delete(id);retiredBuckets[bucket(id)].delete(id);};
 const at=(d,p)=>{try{return readBlock?readBlock(d,p):world.getDimension(d.replace(/^minecraft:/,'')).getBlock(p);}catch{return undefined;}};
 const state=(b,k)=>b?.permutation?.getState(k);
 const change=(b,k,v)=>{
  if(!b)return;
  try {const p=b.permutation,old=p.getState(k);if(old!==undefined&&old!==v)b.setPermutation(p.withState(k,v));}catch{}
 };
 const register=(id,r)=>{if(!mounts.has(id))buckets[bucket(id)].add(id);mounts.set(id,r);for(const slot of r.lamps)if(slot)mounted.set(key(r.d,slot.p),id);};
 const save=(id,r)=>{register(id,r);world.setDynamicProperty(STORE+id,JSON.stringify(r));};
 function clearDigit(r,slot){
  if(!slot.helper)return;
  const p=above(slot.p),b=at(r.d,p);
  if(!b){const id=key(r.d,p),pending={d:r.d,p,t:DIGITS[slot.type]};retire(id,pending);world.setDynamicProperty(VOID+id,JSON.stringify(pending));}
  else if(lampType(b)===DIGITS[slot.type])b.setType('minecraft:air');
  delete slot.helper;
 }
 // Older versions reserved an invisible helper block above a mounted head.
 // Only clear a helper owned by the saved mount record. Do not touch any
 // other block above the signal, and never create a helper for new displays.
 function updateDigit(d,p){
  const id=mounted.get(key(d,p)),r=mounts.get(id);if(!r)return;
  const slot=r.lamps.find(s=>s&&str(s.p)===str(p));
  if(slot?.helper){clearDigit(r,slot);save(id,r);}
 }
 const digitAvailable=(d,p)=>{
  const r=mounts.get(mounted.get(key(d,p)));
  return !!r?.lamps.some(s=>s&&str(s.p)===str(p)&&DIGITS[s.type]);
 };
 function demount(r,slot,b){
  if(!b){const id=key(r.d,slot.p),pending={d:r.d,p:slot.p,t:slot.type,head:true,face:r.face};retire(id,pending);world.setDynamicProperty(VOID+id,JSON.stringify(pending));return;}
  if(lampType(b)!==slot.type||!isMountedSignal(lampType(b)))return;
  const before=b.permutation,standalone=mountedKind(lampType(b));
  const saved=before.getAllStates();
  let next;
  try{next=framed(BlockPermutation,standalone,{},frameColor(before));}
  catch{try{next=BlockPermutation.resolve(standalone);}catch{return false;}}
  const compatible=next.getAllStates();
  for(const k of [MOUNT_FACE,'ct:aspect','ct:signal_direction','ct:bicycle_direction','ct:bus_display_bank','ct:bus_display_slot','ct:countdown_fitted']){
   const value=k===MOUNT_FACE?r.face:saved[k];
   if(value!==undefined&&Object.prototype.hasOwnProperty.call(compatible,k))try{next=next.withState(k,value);}catch{}
  }
  try{b.setPermutation(next);}catch{return false;}
  try{onDemount(r.d,slot.p,slot.type,standalone);}catch{}
  return true;
 }
 const free=(id,r,i,b)=>{
  const slot=r.lamps[i];if(!slot)return;
  if(mounted.get(key(r.d,slot.p))===id)mounted.delete(key(r.d,slot.p));
  clearDigit(r,slot);
  if(demount(r,slot,b)===false&&isMountedSignal(lampType(b))){
   const k=key(r.d,slot.p),pending={d:r.d,p:slot.p,t:slot.type,head:true,face:r.face};
   retire(k,pending);world.setDynamicProperty(VOID+k,JSON.stringify(pending));
  }
  r.lamps[i]=null;
 };
 function discard(id,r,b){
  for(const [i,slot] of r.lamps.entries())if(slot)free(id,r,i,at(r.d,slot.p));
  change(b,MOUNT_HIT,0);
  mounts.delete(id);buckets[bucket(id)].delete(id);dirty.delete(id);world.setDynamicProperty(STORE+id,undefined);
 }
 function migrate(id,r,cells){
  if(r.layout===2)return true;
  if(r.lamps.some((slot,i)=>slot&&(!at(r.d,slot.p)||!at(r.d,cells.slots[i]))))return false;
  for(const [i,slot] of r.lamps.entries()){
   if(!slot)continue;
   const before=at(r.d,slot.p),dest=cells.slots[i],next=at(r.d,dest);
   if(str(slot.p)===str(dest))continue;
   if(lampType(before)!==slot.type||next.typeId!=='minecraft:air'||occupied(key(r.d,dest))||mounted.has(key(r.d,dest))){
    // Preserve a bound standalone lamp rather than overwrite a neighbour.
    free(id,r,i,before);continue;
   }
   const states={};
   for(const k of [MOUNT_FACE,MOUNT_POSE,'ct:aspect','ct:signal_direction','ct:bicycle_direction','ct:bus_display_bank','ct:bus_display_slot','ct:countdown_fitted']){
    const value=state(before,k);if(value!==undefined)states[k]=value;
   }
   const prior=next.permutation;
   try{next.setPermutation(framed(BlockPermutation,slot.type,states,frameColor(before.permutation)));before.setType('minecraft:air');}
   catch{try{next.setPermutation(prior);}catch{}return false;}
   clearDigit(r,slot);
   const old=slot.p;
   mounted.delete(key(r.d,old));slot.p=dest;
   onRelocate(r.d,old,dest,slot.type);
  }
  r.layout=2;save(id,r);return true;
 }
 function reconcile(id,r){
  const b=at(r.d,r.p);if(!b)return;
  const cells=mountCells(r.p,r.face);
  if(lampType(b)!==CLOSE_MOUNT||!cells||state(b,MOUNT_FACE)!==r.face){discard(id,r,b);return;}
  const rear=at(r.d,cells.rear);
  if(rear&&!rodAxis(rear)){discard(id,r,b);return;}
  if(rear){change(b,MOUNT_AXIS,rodAxis(rear));change(b,'ct:arm_back_fit',armBackFit(rear,r.face));}
  if(!migrate(id,r,cells))return;
  let changed=false;
  const targets=r.lamps.map(s=>s?at(r.d,s.p):null);
  for(const [i,slot] of r.lamps.entries()){
   const t=targets[i];
   if(slot&&t&&(!isMountedSignal(lampType(t))||lampType(t)!==slot.type||state(t,MOUNT_FACE)!==r.face)){
    free(id,r,i,t);changed=true;
   }
  }
  const count=r.lamps.filter(Boolean).length;
  if(!count){discard(id,r,b);return;}
  
  change(b,MOUNT_HIT,encodeHitProfiles(...r.lamps.map(l=>hitProfile(l?.type))));
  for(const [i,slot] of r.lamps.entries())if(slot){const pose=mountPose(i,count);change(targets[i],MOUNT_POSE,pose);change(targets[i],'ct:upright_fit',state(b,MOUNT_AXIS)==='upright');if(slot.helper){const helper=at(r.d,above(slot.p));change(helper,MOUNT_POSE,pose);change(helper,'ct:upright_fit',state(b,MOUNT_AXIS)==='upright');}}
  if(changed)save(id,r);
 }
 // Route clicks on the physical head (rendered inside the support cell)
 // to its owning native block. Project hit positions onto the slot axis.
 function target(d,p,hit,clickedFace){
  const r=mounts.get(key(d,p));
  if(!r||!hit||clickedFace!==r.face)return undefined;
  const [x,z]=faceVectors[r.face],lateral=(hit.x-.5)*z-(hit.z-.5)*x;
  const index=mountHitIndex(r.lamps.map(l=>l?.type),lateral,hit.y);
  const slot=r.lamps[index];
  const b=slot&&at(d,slot.p);
  return lampType(b)===slot?.type?b:undefined;
 }
 function orphan(d,p){
  const b=at(d,p),type=lampType(b);
  if(!isMountedSignal(type)||mounted.has(key(d,p)))return false;
  const face=state(b,MOUNT_FACE),slot=state(b,MOUNT_POSE),axis=faceVectors[face];
  if(!axis||typeof slot!=='string')return false;
  const [x,z]=axis,sign=slot.endsWith('right')?-1:1;
  const nearby=[step(p,sign*z,-sign*x),step(p,-x,-z),step(p,-x+z,-z-x)];
  for(const pos of nearby){
   const support=at(d,pos);
   if(!support)return false;
   if(lampType(support)===CLOSE_MOUNT&&state(support,MOUNT_FACE)===face)return false;
  }
  return demount({d,face},{p,type},b)===true;
 }
 function recoverRemovedHolder(d,p,before){
  const face=before?.getAllStates()[MOUNT_FACE],cells=mountCells(p,face);
  if(!cells)return;
  for(const [i,pos] of cells.slots.entries()){
   const b=at(d,pos),slot=state(b,MOUNT_POSE);
   if(state(b,MOUNT_FACE)===face&&typeof slot==='string'&&slot.endsWith(i?'right':'left'))orphan(d,pos);
  }
  for(const pos of cells.legacy){
   const b=at(d,pos);
   if(state(b,MOUNT_FACE)===face)orphan(d,pos);
  }
 }
 function detachMounted(d,p){
  const id=mounted.get(key(d,p)),r=mounts.get(id);
  if(!r)return orphan(d,p);
  const i=r.lamps.findIndex(slot=>slot&&str(slot.p)===str(p));
  if(i<0)return false;
  const b=at(d,p);if(lampType(b)!==r.lamps[i].type)return false;
  free(id,r,i,b);reconcile(id,r);if(mounts.has(id))save(id,r);
  return true;
 }
 function installTarget(d,p,clickedFace,from){
  const direct=at(d,p);
  const r=mounts.get(mounted.get(key(d,p)));
  const holder=direct?.typeId===CLOSE_MOUNT?direct:r&&at(d,r.p);
  if(holder?.typeId!==CLOSE_MOUNT)return undefined;
  const face=state(holder,MOUNT_FACE),[x,z]=faceVectors[face]??[];
  if(x===undefined)return undefined;
  const front=from&&(from.x-holder.x-.5)*x+(from.z-holder.z-.5)*z>.03;
  if(clickedFace!==face&&!front)return undefined;
  return {p:loc(holder),face};
 }
 function beforePlace(e){
  const face=String(e.face).toLowerCase(),b=e.block,d=b?.dimension?.id,n=faceVectors[face];
  if(!n||!d){e.cancel=true;return;}
  const rear=rodAxis(b)?b:at(d,mountCells(loc(b),face).rear),axis=rodAxis(rear);
  if(!axis){e.cancel=true;return;}
  e.permutationToPlace=e.permutationToPlace.withState(MOUNT_FACE,face).withState(MOUNT_AXIS,axis).withState('ct:arm_back_fit',armBackFit(rear,face));
 }
 function attach(player,d,p,clickedFace,type){
  const id=key(d,p),b=at(d,p);if(lampType(b)!==CLOSE_MOUNT)return;
  if(!isMountSignal(type)){notify(player,'mountUprightOnly');return;}
  const face=state(b,MOUNT_FACE),cells=mountCells(p,face);
  if(!cells||clickedFace!==face){notify(player,'mountFrontOnly');return;}
  if(!rodAxis(at(d,cells.rear))){notify(player,'mountNeedRod');return;}
  let r=mounts.get(id);
  if(r){reconcile(id,r);r=mounts.get(id);}

  r??={d,p,face,layout:2,lamps:[null,null]};
  if(r.layout!==2){notify(player,'mountBlocked');return;}
  if(r.lamps.every(Boolean)){notify(player,'mountFull');return;}
  const i=cells.slots.findIndex((pos,j)=>!r.lamps[j]&&at(d,pos)?.typeId==='minecraft:air'&&!occupied(key(d,pos))&&!mounted.has(key(d,pos)));
  if(i<0){notify(player,'mountBlocked');return;}
  const pos=cells.slots[i],target=at(d,pos);
  let inv,item,slot=player.selectedSlotIndex;
  const mode=String(player.getGameMode?.()??'').toLowerCase(), creative=mode==='creative';
  if(mode==='spectator'||mode==='adventure')return;
  if(!creative){
   inv=player.getComponent?.('minecraft:inventory')?.container;
   item=inv?.getItem(slot);
   if(item?.typeId!==type||!(item.amount>0))return;
  }
  const spec=mountedSpec(frameKind(type)),previous=target.permutation;
  const states={[MOUNT_FACE]:face,[MOUNT_POSE]:mountPose(i,r.lamps.some(Boolean)?2:1),'ct:upright_fit':state(b,MOUNT_AXIS)==='upright'};
  if(spec.direction)states['ct:signal_direction']=spec.direction;
  try{
   const placed=framed(BlockPermutation,spec.native,states,'none');
   target.setPermutation(placed);
   if(!creative){
    if(item.amount===1)inv.setItem(slot,undefined);
    else {item.amount--;inv.setItem(slot,item);}
   }
  }catch{try{target.setPermutation(previous);}catch{}notify(player,'mountBlocked');return;}
  r.lamps[i]={p:pos,type:spec.native,original:frameKind(type)};save(id,r);reconcile(id,r);notify(player,'mountAttached',r.lamps.filter(Boolean).length);
 }
 function removed(d,p,before){
  const id=key(d,p),r=mounts.get(id);
  if(r){discard(id,r,at(d,p));return;}
  if(frameKind(before?.type?.id)===CLOSE_MOUNT){recoverRemovedHolder(d,p,before);return;}
  const holder=mounted.get(id),owner=mounts.get(holder);
  if(!owner)return;
  const i=owner.lamps.findIndex(l=>l&&str(l.p)===str(p));
  if(i>=0){free(holder,owner,i,at(d,p));reconcile(holder,owner);if(mounts.has(holder))save(holder,owner);}
 }
 function load(){
  for(const prop of world.getDynamicPropertyIds())if(prop.startsWith(VOID)){try{retire(prop.slice(VOID.length),JSON.parse(world.getDynamicProperty(prop)));}catch{}}
  else if(prop.startsWith(STORE)){
   try{
    const r=JSON.parse(world.getDynamicProperty(prop)),id=prop.slice(STORE.length),cells=mountCells(r.p,r.face);
    if(!cells||key(r.d,r.p)!==id||!Array.isArray(r.lamps)||r.lamps.length!==2)continue;
    r.lamps=r.lamps.map((l,i)=>l&&l.p&&str(l.p)===str((r.layout===2?cells.slots:cells.legacy)[i])&&isMountedSignal(l.type)&&!mounted.has(key(r.d,l.p))?l:null);
    register(id,r);
   }catch{}
  }
 }
 function step(tick){
  const full=tick===undefined;
  const index=auditCursor++%buckets.length;
  // Deduplicate events occurring simultaneously and keep burst work bounded.
  const owners=new Set(full?mounts.keys():buckets[index]);
  if(!full){let n=0;for(const id of dirty){owners.add(id);if(++n>=128)break;}}
  for(const id of owners){dirty.delete(id);const r=mounts.get(id);if(r)reconcile(id,r);}
  for(const id of full?[...retired.keys()]:retiredBuckets[index]){
   const r=retired.get(id);if(!r)continue;
   const b=at(r.d,r.p);if(!b)continue;
   if(r.head){if(!mounted.has(id))demount(r,{p:r.p,type:r.t},b);}
   else if(lampType(b)===r.t&&!mounted.has(key(r.d,{...r.p,y:r.p.y-1})))b.setType('minecraft:air');
   forgetRetired(id);world.setDynamicProperty(VOID+id,undefined);
  }
 }
 return {beforePlace,attach,removed,load,target,detachMounted,installTarget,digitAvailable,updateDigit,touch,step,
  isMounted:(d,p)=>mounted.has(key(d,p))};
}
