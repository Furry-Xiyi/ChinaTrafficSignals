import {uprightCorrection} from './upright-clearance.js';
import {lampType} from './signal-frames.js';
import {onVisualLoad,indexVisualDimension} from './visual-index.js';
export const DIGIT_ENTITY='ct:digit_display';
export const COUNTDOWN_FITTED='ct:countdown_fitted';
const OWNER='ct:digit_owner', READY='ct:digit_ready';
const KEYS=['ct:digit_tens','ct:digit_ones','ct:digit_color','ct:digit_pose'];
const HEAD_TO_LEGACY={
 'ct:mounted_motor':'ct:mount_digit_motor',
 'ct:mounted_bicycle':'ct:mount_digit_bicycle',
 'ct:mounted_pedestrian':'ct:mount_digit_pedestrian'
};
const colors={red:0,green:1,green_flash_off:1,yellow:2};
export function createDigitDisplay(world,system,digitPose,rotations={north:0,east:90,south:180,west:-90}){
 const active=new Map(), pending=new Map(), byEntity=new Map(), placements=new WeakMap();
 const offsets=Object.fromEntries(Object.entries(rotations).map(([face,degrees])=>{
  const yaw=degrees*Math.PI/180;
  return [face,{x:Math.round(Math.sin(yaw)),z:-Math.round(Math.cos(yaw))}];
 }));
 const batch=(ticks,apply)=>{
  const batches=new Map();
  return value=>{
   const at=system.currentTick;
   let rows=batches.get(at);
   if(!rows){
    rows=[];batches.set(at,rows);
    system.runTimeout(()=>{
     batches.delete(at);
     for(const row of rows)apply(row);
    },ticks);
   }
   rows.push(value);
  };
 };
 const valid=e=>{try{return e?.isValid;}catch{return false;}};
 const remove=e=>{
  if(!valid(e))return;
  try{e.remove();}catch{try{e.setProperty(READY,false);}catch{}}
 };
 function forget(id,row){
  if(active.get(id)===row)active.delete(id);
  if(byEntity.get(row.entity.id)===row)byEntity.delete(row.entity.id);
 }
 function clear(id){
  const row=active.get(id);
  if(row){forget(id,row);remove(row.entity);}
  const saved=pending.get(id);
  if(saved){
   pending.delete(id);
   for(const x of saved.values()){byEntity.delete(x.entity.id);remove(x.entity);}
  }
 }
 function hide(id){
  const row=active.get(id);
  if(!row)return;
  if(!valid(row.entity)){forget(id,row);return;}
  if(row.hidden)return;
  try{row.token=undefined;if(row.ready)row.entity.setProperty(READY,false);row.ready=false;row.hidden=true;}
  catch{clear(id);}
 }
 function placement(b,perm){
  const cached=placements.get(perm);
  const type=lampType(b);
  if(cached?.type===type)return cached.value;
  let value;
  if(perm.getState(COUNTDOWN_FITTED)!==false){
   const face=perm.getState('minecraft:cardinal_direction');
   const pose=digitPose(HEAD_TO_LEGACY[type]??type,perm.getState('ct:mount_slot'));
   if(Number.isInteger(pose)&&pose>=0&&Object.hasOwn(offsets,face)){
    const spacing=perm.getState('ct:arm_back_fit')==='upright'||perm.getState('ct:upright_fit')===true ? .1475+uprightCorrection(b.typeId) : .010;
    value={face,pose,spacing,raised:Object.hasOwn(HEAD_TO_LEGACY,type),
     pedestrian:['ct:pedestrian','ct:mounted_pedestrian','ct:mount_digit_pedestrian'].includes(type),
     single:type==='ct:countdown_single'};
   }
  }
  placements.set(perm,{type,value});
  return value;
 }
 const reveal=batch(2,({id,row,token})=>{
  if(active.get(id)!==row||row.token!==token||row.hidden||!valid(row.entity))return;
  try{row.entity.setProperty(READY,true);row.ready=true;}
  catch{clear(id);}
 });
 const watches=typeof world.afterEvents.entityLoad?.subscribe==='function';
 const indexedDims=new Set();
 function firstIndex(d){
  if(!watches||indexedDims.has(d.id))return;
  try{
   if(indexVisualDimension(world,d)){indexedDims.add(d.id);return;}
   const residents=d.getEntities({type:DIGIT_ENTITY});
   indexedDims.add(d.id);
   for(const entity of residents)onLoad({entity});
  }catch{}
 }
 function take(id,d,p){
  const entries=pending.get(id);pending.delete(id);
  let hit;
  if(entries)for(const saved of entries.values()){
   const e=saved.entity;byEntity.delete(e.id);
   try{
    const l=e.location;
    if(!hit&&valid(e)&&e.dimension.id===d.id&&Math.hypot(l.x-p.x,l.y-p.y,l.z-p.z)<=.24){hit=e;continue;}
   }catch{}
   remove(e);
  }
  if(!hit&&!watches)try{
   for(const e of d.getEntities({type:DIGIT_ENTITY,location:p,maxDistance:.24})){
    if(valid(e)&&e.getDynamicProperty(OWNER)===id){if(hit)remove(e);else hit=e;}
   }
  }catch{}
  return hit;
 }
 function update(id,b,aspect,number,state){
  if(!b||!Number.isInteger(number)||number<1||number>99||!Object.hasOwn(colors,aspect))return clear(id);
  const pose=placement(b,state??b.permutation);
  if(!pose||(pose.single&&number>9))return clear(id);
  const color=pose.pedestrian&&(aspect==='green'||aspect==='green_flash_off')?2:colors[aspect];
  const anchor=pose.face+':'+pose.pose+':'+pose.spacing;
  let row=active.get(id);
  if(row&&!valid(row.entity)){forget(id,row);row=undefined;}
  // Rotation must never tween a visible numeral through the housing.
  if(row&&row.anchor!==anchor){clear(id);row=undefined;}
  if(row&&!row.hidden&&row.number===number&&row.color===color)return;
  try{
   if(!row){
    const dir=offsets[pose.face], d=b.dimension;
    const p={x:b.x+.5+dir.x*pose.spacing,y:b.y+(pose.raised?1:0),z:b.z+.5+dir.z*pose.spacing};
    firstIndex(d);
    let e=take(id,d,p);
    const wasSaved=!!e;
    if(!e)e=d.spawnEntity(DIGIT_ENTITY,p,{initialRotation:rotations[pose.face]});
    row={id,entity:e,anchor,ready:false,hidden:true,props:wasSaved?undefined:[0,0,0,0]};
    active.set(id,row);byEntity.set(e.id,row);
    if(wasSaved){
     e.setProperty(READY,false);
     e.teleport(p,{dimension:d,rotation:{x:0,y:rotations[pose.face]},keepVelocity:false});
    }else e.setDynamicProperty(OWNER,id);
   }
   const props=[Math.floor(number/10),number%10,color,pose.pose];
   for(let i=0;i<KEYS.length;i++)if(row.props?.[i]!==props[i])row.entity.setProperty(KEYS[i],props[i]);
   row.props=props;row.number=number;row.color=color;
   if(row.hidden){row.hidden=false;row.token={};reveal({id,row,token:row.token});}
  }catch{clear(id);}
 }
 const discardOrphan=batch(20,saved=>{
  const {id,entity}=saved;
  if(byEntity.get(entity.id)!==saved)return;
  byEntity.delete(entity.id);
  const entries=pending.get(id);entries?.delete(entity.id);
  if(!entries?.size)pending.delete(id);
  remove(entity);
 });
 function onLoad({entity}){
  if(entity.typeId!==DIGIT_ENTITY||!valid(entity))return;
  try{
   const indexed=byEntity.get(entity.id);
   if(indexed&&valid(indexed.entity))return;
   if(indexed){
    byEntity.delete(entity.id);
    if(active.get(indexed.id)===indexed)active.delete(indexed.id);
    else {
     const entries=pending.get(indexed.id);
     entries?.delete(entity.id);
     if(!entries?.size)pending.delete(indexed.id);
    }
   }
   const id=entity.getDynamicProperty(OWNER);
   if(typeof id!=='string'){
    // Do not delete a just-spawned entity before its owner tag is written.
    system.runTimeout(()=>{if(!byEntity.has(entity.id))remove(entity);},1);
    return;
   }
   const current=active.get(id);
   if(current&&valid(current.entity)){remove(entity);return;}
   if(current)forget(id,current);
   // Saved entities may have been visible before unload. Blank immediately
   // and reveal only when a controller publishes a fresh validated value.
   entity.setProperty(READY,false);
   const saved={id,entity};
   let entries=pending.get(id);
   if(!entries)pending.set(id,entries=new Map());
   entries.set(entity.id,saved);byEntity.set(entity.id,saved);
   discardOrphan(saved);
  }catch{remove(entity);}
 }
 onVisualLoad(world,onLoad); // EntityLoadAfterEventSignal takes only a callback; onLoad filters type before native calls.
 // World load can precede already-loaded saved entities and hot reload may
 // not replay every entityLoad event. Sweep just this type once per dimension.
 world.afterEvents.worldLoad?.subscribe(()=>{
  for(const name of ['overworld','nether','the_end'])try{firstIndex(world.getDimension(name));}catch{}
 });
 world.afterEvents.entityRemove?.subscribe(({removedEntityId,typeId})=>{
  if(typeId!==DIGIT_ENTITY)return;
  const row=byEntity.get(removedEntityId);
  if(!row||valid(row.entity))return;
  byEntity.delete(removedEntityId);
  if(active.get(row.id)===row)active.delete(row.id);
  else{
   const entries=pending.get(row.id);
   entries?.delete(removedEntityId);
   if(!entries?.size)pending.delete(row.id);
  }
 },{entityTypes:[DIGIT_ENTITY]});
 return {update,clear,hide};
}

