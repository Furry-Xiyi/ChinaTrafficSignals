import {onVisualLoad,indexVisualDimension} from './visual-index.js';
export const SPEAKER_ITEM='ct:pedestrian_speaker';
export const SPEAKER_ENTITY='ct:pedestrian_speaker_visual';
const STORE='ct:ped_speaker/',OWNER='ct:ped_speaker_owner',READY='ct:ped_speaker_ready',POSE='ct:ped_speaker_pose';
const rotations={north:0,east:90,south:180,west:-90};
const slots={pair_left:1,pair_right:2,single_left:3,single_right:4};
export const acceptsSpeaker=type=>type==='ct:pedestrian'||type==='ct:mounted_pedestrian';
export function speakerCadence(aspect){
 return aspect==='red'?{period:16,sound:'ct.pedestrian_speaker.red'}:aspect==='green'?{period:1.6,sound:'ct.pedestrian_speaker.green'}:null;
}
// Use the same yaw/depth transform as the existing digit overlays. This keeps
// the upper mounting foot flush with native pedestrian housing in all poses.
export function speakerPlacement(b,type){
 const p=b.permutation,face=p.getState('minecraft:cardinal_direction');
 if(!Object.hasOwn(rotations,face)||!acceptsSpeaker(type))return null;
 const pose=type==='ct:pedestrian'?0:slots[p.getState('ct:mount_slot')];
 if(!Number.isInteger(pose))return null;
 const upright=p.getState('ct:arm_back_fit')==='upright'||p.getState('ct:upright_fit')===true;
 const spacing=upright ? .1375 : 0, yaw=rotations[face],r=yaw*Math.PI/180;
 return {pose,yaw,anchor:face+':'+pose+':'+upright,position:{x:b.x+.5+Math.round(Math.sin(r))*spacing,
  y:b.y,z:b.z+.5-Math.round(Math.cos(r))*spacing}};
}
export function createPedestrianSpeaker({world,system,readBlock,key,lampType,isBound}){
 const records=new Map(),active=new Map(),byEntity=new Map(),pending=new Map(),audible=new Set();
 let loaded=false;
 const valid=e=>{try{return !!e?.isValid;}catch{return false;}};
 const remove=e=>{try{if(valid(e))e.remove();}catch{}};
 const mute=r=>{r.aspect='dark';r.due=undefined;};
 function discard(id){
  audible.delete(id);
  const row=active.get(id);
  if(row){active.delete(id);byEntity.delete(row.entity.id);remove(row.entity);}
  const others=pending.get(id);
  if(others){pending.delete(id);for(const e of others)remove(e);}
 }
 function forget(id){
  if(!records.has(id))return false;
  world.setDynamicProperty(STORE+id,undefined);
  records.delete(id);discard(id);return true;
 }
 function take(id,d){
  const others=pending.get(id);pending.delete(id);
  let found;
  for(const e of others??[]){
   if(valid(e)&&e.dimension.id===d.id&&!found)found=e;else remove(e);
  }
  return found;
 }
 function show(id,b,r){
  const place=speakerPlacement(b,lampType(b));
  if(!place)return false;
  let row=active.get(id);
  if(row&&!valid(row.entity)){active.delete(id);byEntity.delete(row.entity.id);row=undefined;}
  if(row&&row.anchor===place.anchor)return true;
  let e=row?.entity;
  try{
   if(!e){
    // Shared visual-family index enumerates residents just once per dimension.
    indexVisualDimension(world,b.dimension);
    e=take(id,b.dimension);
    if(!e){e=b.dimension.spawnEntity(SPEAKER_ENTITY,place.position,{initialRotation:place.yaw});e.setDynamicProperty(OWNER,id);}
    else e.setProperty(READY,false);
   }
   e.setProperty(READY,false);
   e.setProperty(POSE,place.pose);
   e.teleport(place.position,{dimension:b.dimension,rotation:{x:0,y:place.yaw},keepVelocity:false});
   row={entity:e,anchor:place.anchor};
   active.set(id,row);byEntity.set(e.id,id);r.location={x:place.position.x,y:place.position.y+1.13,z:place.position.z};
   // Delay visibility one tick so pose sync precedes rendering.
   system.runTimeout(()=>{if(active.get(id)===row&&valid(e))try{e.setProperty(READY,true);}catch{discard(id);}},1);
   return true;
  }catch{if(e){active.delete(id);byEntity.delete(e.id);remove(e);}return false;}
 }
 function install(d,p,b){
  const id=key(d,p);
  if(records.has(id)||!acceptsSpeaker(lampType(b)))return false;
  const r={d,p:{x:p.x,y:p.y,z:p.z},aspect:'dark'};
  world.setDynamicProperty(STORE+id,JSON.stringify({d,p:r.p}));
  records.set(id,r);
  if(show(id,b,r))return true;
  forget(id);return false;
 }
 function relocate(d,p,q,b){
  const from=key(d,p),to=key(d,q),r=records.get(from);
  if(!r||from===to)return;
  if(records.has(to)||!acceptsSpeaker(lampType(b)))return;
  world.setDynamicProperty(STORE+to,JSON.stringify({d,p:q}));
  world.setDynamicProperty(STORE+from,undefined);
  records.delete(from);discard(from);
  const next={d,p:{x:q.x,y:q.y,z:q.z},aspect:'dark'};records.set(to,next);
  show(to,b,next);
 }
 function update(id,b,aspect){
  const r=records.get(id);if(!r)return;
  if(!acceptsSpeaker(lampType(b)))return forget(id);
  const next=isBound(id)&&speakerCadence(aspect)?aspect:'dark';
  if(r.aspect!==next){r.aspect=next;r.due=undefined;}
  show(id,b,r);
 }
 function audit(){
  for(const [id,r] of records){
   const b=readBlock(r.d,r.p);
   if(!b){mute(r);r.audible=false;discard(id);continue;}
   const type=lampType(b);
   if(!acceptsSpeaker(type)){forget(id);continue;}
   if(!show(id,b,r)){mute(r);r.audible=false;audible.delete(id);continue;}
   if(!isBound(id))mute(r);
   // Limit per-device sound work to loaded devices with a nearby listener.
   try{r.audible=b.dimension.getPlayers({location:r.location,maxDistance:13}).length>0;r.dimension=b.dimension;}
   catch{r.audible=false;}
   if(r.audible)audible.add(id);else audible.delete(id);
  }
 }
 function tick(tick){
  if(!loaded||!records.size)return;
  if(tick%20===0)audit();
  for(const id of audible){
   const r=records.get(id);if(!r?.audible||!valid(active.get(id)?.entity)||!isBound(id))continue;
   const cadence=speakerCadence(r.aspect);if(!cadence)continue;
   if(r.due!==undefined&&tick<r.due)continue;
   const last=r.due??tick;
   // No catch-up bursts after lag or chunk reload. Fractional 1.6-tick
   // intervals alternate naturally and average exactly 750 pulses/minute.
   r.due=(tick-last>=cadence.period?tick:last)+cadence.period;
   let volume=.68;
   try{const time=world.getTimeOfDay();if(time>=13000&&time<23000)volume=.40;}catch{}
   try{r.dimension.playSound(cadence.sound,r.location,{volume,pitch:1});}catch{}
  }
 }
 function onLoad({entity}){
  if(entity.typeId!==SPEAKER_ENTITY||!valid(entity))return;
  // The load event may fire before a newly spawned entity's owner exists.
  system.runTimeout(()=>{
   if(!valid(entity)||byEntity.has(entity.id))return;
   try{
    entity.setProperty(READY,false);
    const id=entity.getDynamicProperty(OWNER);
    if(typeof id!=='string'||loaded&&!records.has(id)){remove(entity);return;}
    if(active.has(id)&&valid(active.get(id).entity)){remove(entity);return;}
    let a=pending.get(id);if(!a)pending.set(id,a=new Set());a.add(entity);
    const r=records.get(id),b=r&&readBlock(r.d,r.p);
    if(b&&acceptsSpeaker(lampType(b)))show(id,b,r);
   }catch{remove(entity);}
  },1);
 }
 onVisualLoad(world,onLoad);
 world.afterEvents.entityRemove?.subscribe(({removedEntityId,typeId})=>{
  if(typeId!==SPEAKER_ENTITY)return;
  const id=byEntity.get(removedEntityId);if(!id)return;
  byEntity.delete(removedEntityId);if(active.get(id)?.entity.id===removedEntityId)active.delete(id);
 },{entityTypes:[SPEAKER_ENTITY]});
 function load(ids=world.getDynamicPropertyIds()){
  for(const prop of ids){
   if(!prop.startsWith(STORE))continue;
   try{
    const r=JSON.parse(world.getDynamicProperty(prop)),id=prop.slice(STORE.length);
    if(typeof r.d==='string'&&r.p&&[r.p.x,r.p.y,r.p.z].every(Number.isInteger)&&key(r.d,r.p)===id)records.set(id,{...r,aspect:'dark'});
   }catch{}
  }
  loaded=true;for(const [id,rows] of pending)if(!records.has(id)){for(const e of rows)remove(e);pending.delete(id);}
  // Wait for the shared startup visual index and deferred entityLoad callbacks
  // before repairing missing accessories; this avoids loading duplicate visuals.
  system.runTimeout(audit,3);
 }
 return {load,has:id=>records.has(id),update,install,forget,relocate,tick};
}

