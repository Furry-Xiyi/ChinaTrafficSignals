// Only exact pass-through block families and an explicit published tag.  Unknown
// or unavailable permutations must never be silently classified as empty.
const emptyId=id=>id==="minecraft:air"||/^minecraft:light_block(?:_(?:[0-9]|1[0-5]))?$/.test(id??"")||
 /^ct:signal_point_(?:red|yellow|green)$/.test(id??"")||
 /^xiyi_santana:beam_light_(?:near|far)$/.test(id??"")||
 /^crm:o_[0-9a-f]{12}$/.test(id??"")||
 /^crm:cover_page_\d+$/.test(id??"")||
 /^crm:roadside_surface_\d+$/.test(id??"");
export function emptySlopeSpace(value){
 try{const p=value?.permutation??value,id=p?.type?.id??value?.typeId;
  return !!id&&(emptyId(id)||p?.hasTag?.("xiyicity:noncolliding")===true);
 }catch{return false;}
}
export const sameEmptyChange=c=>emptySlopeSpace(c?.previousPermutation)&&emptySlopeSpace(c?.blockPermutation);
export function relevantNeighbours(e,accept=()=>true){
 try{const changes=e.getChanges?.();if(!changes)return true;return changes.some(c=>!sameEmptyChange(c)&&accept(c));}
 catch{return true;}
}
// Immutable, shape-only memo; never retain native Block/Dimension handles,
// coordinates, or stale chunk data across ticks. Cache only actual states read
// from the current permutation, with bounded lifetime in entry count.
export function immutableProfileMemo(decode,isCandidate,max=512){
 const cache=new Map();
 return b=>{
  if(!b||!isCandidate(b.typeId))return decode(b);
  try{
   const p=b.permutation,states=p?.getAllStates?.();if(!states)return decode(b);
   const k=b.typeId+"|"+JSON.stringify(Object.keys(states).sort().map(n=>[n,states[n]]));
   if(cache.has(k))return cache.get(k);
   const profile=decode(b);
   if(cache.size>=max)cache.delete(cache.keys().next().value);
   cache.set(k,profile);return profile;
  }catch{return decode(b);}
 };
}
export const profileID=id=>/^crm:(?:asphalt(?:_old|_curb(?:_old)?)?|m_[a-f0-9]{12}|ramp_(?:asphalt|span|fold)_.+)$/.test(id??"")||/^xychannel:walk_/.test(id??"")||/^minecraft:(?:[a-z0-9_]+_)?slab[2-4]?$/.test(id??"");
// Reuse exact native block references only in one synchronous calculation.
export function slopeReads(dimension){
 const cache=new Map();
 return (x,y,z)=>{
  const k=x+","+y+","+z;
  if(!cache.has(k)){try{cache.set(k,dimension.getBlock({x,y,z}));}catch{cache.set(k,undefined);}}
  return cache.get(k);
 };
}
// Actual dependency validation every native periodic tick. On a cache hit
// no geometry calculation occurs; an unloaded reference invalidates rather
// than resembling air. Finite cache, no world/chunk scan, and no retained
// native handles. The caller returns true after a write so we discard it.
export function stateSignature(b,full=true){
 try{
  if(!b)return undefined;
  const id=b.typeId;if(!id)return undefined;
  if(!full)return id+"|"+Number(b.isSolid===true)+Number(b.isAir===true)+Number(b.isLiquid===true);
  const p=b.permutation,states=p?.getAllStates?.();if(!states)return undefined;
  return id+"|"+JSON.stringify(Object.keys(states).sort().map(k=>[k,states[k]]));
 }catch{return undefined;}
}
export function dependencyMemo(depSign=stateSignature,limit=256){
 const cache=new Map();
 return (block,compute)=>{
  const d=block.dimension,key=d.id+"|"+block.x+","+block.y+","+block.z,own=stateSignature(block);
  if(own===undefined){cache.delete(key);return compute(slopeReads(d));}
  const previous=cache.get(key),read=slopeReads(d);
  if(previous?.own===own&&previous.deps.every(([x,y,z,sig])=>depSign(read(x,y,z))===sig)){
   cache.delete(key);cache.set(key,previous);return false;
  }
  cache.delete(key);
  const dependencies=new Map();
  const observe=(x,y,z)=>{const k=x+","+y+","+z,b=read(x,y,z);if(!dependencies.has(k))dependencies.set(k,[x,y,z,b]);return b;};
  const changed=compute(observe);
  if(changed)return changed;
  const deps=[...dependencies.values()].map(([x,y,z,b])=>[x,y,z,depSign(b)]);
  if(deps.every(row=>row[3]!==undefined)){
   if(cache.size>=limit)cache.delete(cache.keys().next().value);
   cache.set(key,{own,deps});
  }
  return changed;
 };
}
