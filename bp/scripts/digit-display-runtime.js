import {lampType} from './signal-frames.js';
// One display per active head. Controllers already compute phase and remaining time.
// This renderer only consumes the resulting digits and does not run a timer.
export const DIGIT_ENTITY='ct:digit_display';
export const COUNTDOWN_FITTED='ct:countdown_fitted';
const OWNER='ct:digit_owner';
const READY='ct:digit_ready';
const HEAD_TO_LEGACY={
 'ct:mounted_motor':'ct:mount_digit_motor',
 'ct:mounted_bicycle':'ct:mount_digit_bicycle',
 'ct:mounted_pedestrian':'ct:mount_digit_pedestrian'
};
const colors={red:0,green:1,green_flash_off:1,yellow:2};
const loc=b=>({x:b.x+.5,y:b.y+(HEAD_TO_LEGACY[lampType(b)]?1:0),z:b.z+.5});
export function createDigitDisplay(world,system,digitPose,rotations={north:0,east:90,south:180,west:-90}){
 const active=new Map();
 const outward=0.005;
 const offsets=Object.fromEntries(Object.entries(rotations).map(([face,degrees])=>{
  const yaw=degrees*Math.PI/180;
  return [face,{x:Math.round(Math.sin(yaw))*outward,z:-Math.round(Math.cos(yaw))*outward}];
 }));
 const remove=e=>{try{if(e?.isValid)e.remove();}catch{}};
 function clear(id){
  const row=active.get(id);
  active.delete(id);
  remove(row?.entity);
 }
 // Ordinary yellow blanks the integrated display briefly. Keep the same
 // renderer hidden using its existing render-controller property; all other
 // invalidations, power-offs, unlinks and chunk losses still call clear().
 function hide(id){
  const row=active.get(id);
  if(!row?.entity?.isValid){active.delete(id);return;}
  if(row.hidden)return;
  try{row.entity.setProperty(READY,false);row.hidden=true;row.token={};}
  catch{clear(id);}
 }
 function matching(d,p,id){
  try{return d.getEntities({type:DIGIT_ENTITY,location:p,maxDistance:.24})
   .filter(e=>e.isValid&&e.getDynamicProperty(OWNER)===id);}
  catch{return [];}
 }
 function update(id,b,aspect,number,state){
  if(!b||!Number.isInteger(number)||number<1||number>99||!(aspect in colors))return clear(id);
  if(lampType(b)==='ct:countdown_single'&&number>9)return clear(id);
  const perm=state??b.permutation;
  if(perm.getState(COUNTDOWN_FITTED)===false)return clear(id);
  const face=perm.getState('minecraft:cardinal_direction');
  const pose=digitPose(HEAD_TO_LEGACY[lampType(b)]??lampType(b),perm.getState('ct:mount_slot'));
  if(!Number.isInteger(pose)||pose<0||!Number.isFinite(rotations[face]))return clear(id);
  const pedestrian=lampType(b)==='ct:pedestrian'||lampType(b)==='ct:mounted_pedestrian'||lampType(b)==='ct:mount_digit_pedestrian';
  const digitAspect=pedestrian&&(aspect==='green'||aspect==='green_flash_off')?'yellow':aspect;
  const p=loc(b);
  const spacing=(perm.getState('ct:arm_back_fit')==='upright'||perm.getState('ct:upright_fit')===true)?.075:0;
  p.x+=offsets[face].x*(1+spacing/outward);
  p.z+=offsets[face].z*(1+spacing/outward);
  const color=colors[digitAspect], sig=[number,color,face,pose].join(':');
  let previous=active.get(id);
  const anchor=face+':'+pose+':'+spacing;
  // Rotation is part of the position. Replacing a reoriented renderer avoids
  // tweening its optical surface from the old direction through the lamp.
  if(previous?.entity?.isValid&&previous.anchor!==anchor){
   clear(id);
   previous=undefined;
  }
  if(previous?.entity?.isValid&&!previous.hidden&&previous.sig===sig)return;
  let entity=previous?.entity,provisional;
  try{
   if(!entity?.isValid){
    const residents=matching(b.dimension,p,id);
    entity=residents.shift();
    if(!entity){entity=b.dimension.spawnEntity(DIGIT_ENTITY,p,{initialRotation:rotations[face]});provisional=entity;}
    else{
     entity.setProperty(READY,false);
     entity.teleport(p,{dimension:b.dimension,rotation:{x:0,y:rotations[face]},keepVelocity:false});
    }
    for(const duplicate of residents)remove(duplicate);
    entity.setDynamicProperty(OWNER,id);
   }
   const needsReveal=entity!==previous?.entity||previous.anchor!==anchor||previous.hidden;
   if(needsReveal&&!previous?.hidden)entity.setProperty(READY,false);
   const props={'ct:digit_tens':Math.floor(number/10),'ct:digit_ones':number%10,'ct:digit_color':color,'ct:digit_pose':pose};
   for(const [k,v] of Object.entries(props))if(entity.getProperty(k)!==v)entity.setProperty(k,v);
   const token=needsReveal?{}:previous?.token;
   active.set(id,{entity,sig,anchor,token});
   if(needsReveal)system.runTimeout(()=>{
    const current=active.get(id);
    if(current?.entity!==entity||current?.token!==token||!entity.isValid)return;
    try{entity.setProperty(READY,true);}catch{}
   },2);
  }catch{remove(provisional);if(previous&&!previous.entity?.isValid)active.delete(id);}
 }
 // Chunk/restart cleanup does not scan the world. Live renders can be reused by
 // the next controller update; abandoned saved entities are removed on load.
 world.afterEvents.entityLoad?.subscribe(({entity})=>{
  if(entity.typeId!==DIGIT_ENTITY)return;
  system.runTimeout(()=>{
   try{
    if(!entity.isValid)return;
    const id=entity.getDynamicProperty(OWNER), known=active.get(id);
    if(!known||known.entity.id!==entity.id)remove(entity);
   }catch{}
  },20);
 });
 return {update,clear,hide};
}

