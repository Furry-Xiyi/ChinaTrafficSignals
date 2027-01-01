// Client-specific continuous marker emitters. One transient actor is shared
// by all viewers of a physical marker; its base property is always hidden.
// Only viewer changes produce network writes, never the snapshot cadence.
const TYPE='ct:bound_flame_marker', COLOR='ct:marker_color';
const COLOR_IDS=Object.freeze({green:1,red:2,yellow:3});
const markers=new Map(), retiring=new Map();
export function wantFlame(wanted,player,id,color,spot){
 const value=COLOR_IDS[color];
 if(!value)return;
 const dim=player.dimension, key=dim.id+'|'+id;
 let row=wanted.get(key);
 if(!row){row={dim,spot,viewers:new Map()};wanted.set(key,row);}
 row.viewers.set(player.id,{player,color:value});
}
const sameSpot=(a,b)=>a.x===b.x&&a.y===b.y&&a.z===b.z;
function valid(actor){try{return !!actor?.isValid;}catch{return false;}}
function hide(actor,player){
 if(!valid(actor))return true;
 try{player.removePropertyOverrideForEntity(actor,COLOR);return true;}catch{}
 try{player.setPropertyOverrideForEntity(actor,COLOR,0);return true;}catch{return false;}
}
function retire(marker,online,key){
 if(!marker)return;
 const actor=marker.actor;
 if(!valid(actor))return;
 // Native transient entity deletion stops the entity-attached emitter.
 // Hide per player first as a fallback if a native removal races chunk unload.
 for(const id of marker.viewers.keys()){
  const p=online.get(id);
  if(p)hide(actor,p);
 }
 try{actor.remove();if(!valid(actor))return;}catch{}
 retiring.set(actor,{key,viewers:new Set(marker.viewers.keys())});
}
function clearRetiring(online){
 const blocked=new Set();
 for(const [e,row] of retiring){
  if(!valid(e)){retiring.delete(e);continue;}
  for(const id of row.viewers){const p=online.get(id);if(p&&hide(e,p))row.viewers.delete(id);}
  try{e.remove();if(!valid(e)){retiring.delete(e);continue;}}catch{}
  // Do not stack a new actor on a still-valid actor whose removal failed.
  if(row.key!==undefined)blocked.add(row.key);
 }
 return blocked;
}
function create(row){
 let actor;
 try{
  actor=row.dim.spawnEntity(TYPE,row.spot);
  return {actor,spot:row.spot,viewers:new Map()};
 }catch{
  if(valid(actor))try{actor.remove();}catch{retiring.set(actor,{key:undefined,viewers:new Set()});}
 }
}
export function syncFlames(wanted,online){
 const blocked=clearRetiring(online);
 for(const [key,m] of markers){
  if(wanted.has(key)&&valid(m.actor))continue;
  retire(m,online,key);
  markers.delete(key);
 }
 for(const [key,row] of wanted){
  let m=markers.get(key);
  if(m){
   let recycle=false;
   // A disconnected owner cannot retain a private override on a shared actor.
   // Recycle only in this exceptional case, or a failed override revocation.
   // Ordinary selection/color changes never recreate the marker.
   for(const id of m.viewers.keys()){
    if(row.viewers.has(id))continue;
    const p=online.get(id);
    if(!p||!hide(m.actor,p)){recycle=true;break;}
    m.viewers.delete(id);
   }
   if(!recycle&&!sameSpot(m.spot,row.spot)){
    try{m.actor.teleport(row.spot);m.spot=row.spot;}catch{recycle=true;}
   }
   if(recycle){retire(m,online,key);if(valid(m.actor))blocked.add(key);markers.delete(key);m=undefined;}
  }
  if(!m){
   if(blocked.has(key))continue;
   m=create(row);
   if(!m)continue; // unloaded positions are never forced to load
   markers.set(key,m);
  }
  for(const [id,v] of row.viewers){
   if(m.viewers.get(id)===v.color)continue;
   try{
    // Stable API applies to exactly this player. Do not set the base property
    // to a visible color, even on API failure.
    v.player.setPropertyOverrideForEntity(m.actor,COLOR,v.color);
    m.viewers.set(id,v.color);
   }catch{} // next ordinary snapshot retries, without recreating the actor
  }
 }
}
// No actor survives save/load: minecraft:transient is authoritative. This
// additionally removes stale actors if the module is hot-reloaded and ignores
// new actors already registered by the runtime.
export function installFlameCleanup(world,system){
 const online=()=>new Map(world.getAllPlayers().map(p=>[p.id,p]));
 world.afterEvents.playerHotbarSelectedSlotChange?.subscribe(({player,itemStack})=>{
  if(markers.size&&itemStack?.typeId!=='ct:linker')removeFlameViewer(player.id,online());
 });
 world.afterEvents.playerDimensionChange?.subscribe(({player})=>{
  if(markers.size)removeFlameViewer(player.id,online());
 });
 world.afterEvents.entityLoad.subscribe(({entity})=>{
  try{
   if(entity.typeId!==TYPE)return;
   system.run(()=>{
    if(valid(entity)&&![...markers.values()].some(m=>m.actor.id===entity.id)){
     try{entity.remove();}catch{retiring.set(entity,{key:undefined,viewers:new Set()});}
    }
   });
  }catch{}
 });
 world.afterEvents.worldLoad.subscribe(()=>{
  for(const name of ['overworld','nether','the_end'])try{
   for(const actor of world.getDimension(name).getEntities({type:TYPE})){
    if(![...markers.values()].some(m=>m.actor.id===actor.id))try{actor.remove();}catch{retiring.set(actor,{key:undefined,viewers:new Set()});}
   }
  }catch{}
 });
}
export function removeFlameAt(dim,id,online){
 const key=dim+'|'+id,m=markers.get(key);
 if(m){retire(m,online(),key);markers.delete(key);}
}
export function removeFlameViewer(id,online){
 for(const [key,m] of markers){
  if(!m.viewers.has(id))continue;
  const p=online.get(id);
  if(m.viewers.size===1||!p||!hide(m.actor,p)){
   retire(m,online,key);markers.delete(key);
  }else m.viewers.delete(id);
 }
}