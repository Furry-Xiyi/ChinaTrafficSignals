import {world,system,BlockPermutation} from '@minecraft/server';
import {createPointProxy} from './point-proxy.js';
import {PORTABLE_POINT_COLORS} from './portable-point-colors.js';
const points=createPointProxy((id,states)=>BlockPermutation.resolve(id,states),()=>system.currentTick);
const BASE='ct:portable_signal', HEAD='ct:portable_head';
const directions=['south','east','north','west'];
export const isPortable=t=>t===BASE||t===HEAD;
const read=(b,k)=>b.permutation.getState('ct:pt_'+k);
const OPTIC='ct:portable_optics';
const CONFIG='ct:pt_config', AUTO=27;
function neighbor(b,dy){
 try{return b.offset({x:0,y:dy,z:0})}catch{return undefined}
}
function clearAbove(b){
 const h=neighbor(b,1);
 if(!h?.isAir)return false;
 for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]]){
  let other;
  try{other=b.offset({x,y:0,z})}catch{}
  if(other?.typeId===BASE)return false;
 }
 return true;
}
const states=(m,f)=>Object.fromEntries(directions.map((k,i)=>['ct:pt_'+k,f(m[i])]));
// Upper 1 represents both types with a left arrow. Lower 1 represents both types with a right arrow.
const upper=[0,1,1,2,3],lower=[0,1,2,1,3];
function modes(b,h){
 return directions.map(k=>upper.findIndex((v,i)=>v===read(h,k)&&lower[i]===read(b,k)));
}
function update(block,values){
 let perm=block.permutation;
 for(const [k,v] of Object.entries(values))if(perm.getState(k)!==v)perm=perm.withState(k,v);
 if(!block.permutation.matches(block.typeId,values))block.setPermutation(perm);
}
function center(b){const p=b.location;return {x:p.x+.5,y:p.y,z:p.z+.5};}
function opticAt(b,create=false){
 const p=center(b);try{
  const list=b.dimension.getEntities({type:OPTIC,location:p,maxDistance:.2});
  const first=list.find(e=>e.isValid!==false);
  if(create){
   for(const e of list)if(e!==first)try{e.remove();}catch{}
   // Entity render basis adds 180 degrees to the block model basis.
   if(!first)return b.dimension.spawnEntity(OPTIC,p,{initialRotation:180});
   try{first.setRotation({x:0,y:180});}catch{}
  }
  return first;
 }catch{return undefined;}
}
function config(e){const n=e?.getProperty(CONFIG);return Number.isInteger(n)&&n>=0&&n<=AUTO?n:AUTO;}
function manual(n){const step=Math.floor(n/3);return [step,n%3+(step%3===2?3:0)];}
export function applyPortable(b,h,m,n,right,automatic=n>=9){
 if(b?.typeId!==BASE||h?.typeId!==HEAD||m.length!==4||m.some(i=>!Number.isInteger(i)||i<0||i>=upper.length))return false;
 const e=opticAt(b);if(!e)return false;
 const c=automatic?AUTO:n*3+right%3;
 if(!Number.isInteger(c)||c<0||c>AUTO)return false;
 update(h,states(m,i=>upper[i]));
 update(b,states(m,i=>lower[i]));
 e.setProperty(CONFIG,c);
 return true;
}
// Absolute world ticks preserve synchronization across unloaded chunks. Each stage has an all-red gap.
export function cycle(m,ticks){
 const seq=[];
 for(let axis=0;axis<2;axis++){
  const pair=[m[axis],m[axis+2]];
  if(pair.every(v=>v===4))continue;
  const n=9+axis*4,r=6+axis*2;
  seq.push([15,n,r],[3,n+1,r+1],[2,17,0]);
  if(pair.some(v=>v===1||v===2))seq.push([7,n+2,0],[3,n+3,0],[2,17,0]);
 }
 if(!seq.length)return [17,0];
 let t=Math.floor(ticks/20)%seq.reduce((s,a)=>s+a[0],0);
 for(const [duration,n,r] of seq){if(t<duration)return [n,r];t-=duration}
 return [17,0];
}

// Base is the only phase writer. Entities have no AI/collision/physics.
// Native block tick remains load-aware and recreates only missing optics.
const cache=new Map();
const idOf=b=>b.dimension.id+'|'+b.x+','+b.y+','+b.z;
function forget(b){const k=idOf(b);cache.delete(k);points.clearOwner(b.dimension.id+"|"+b.x+","+(b.y+1)+","+b.z);const e=opticAt(b);if(e)try{e.remove();}catch{}}
function ensure(b,h){
 const k=idOf(b);let e=cache.get(k);
 try{if(!e?.isValid||e.dimension.id!==b.dimension.id||Math.hypot(e.location.x-b.x-.5,e.location.y-b.y,e.location.z-b.z-.5)>.1)e=undefined;}catch{e=undefined;}
 if(!e){e=opticAt(b,true);if(!e){cache.delete(k);points.sync(h,{},"portable");return;}cache.set(k,e);}
 const m=modes(b,h);if(m.includes(-1)){points.sync(h,{},"portable");return;}
 const c=config(e),[n,r]=c===AUTO?cycle(m,world.getAbsoluteTime()):manual(c);
 const wanted={};for(const [i,dir] of directions.entries()){const color=PORTABLE_POINT_COLORS[dir]?.[m[i]*180+n*10+r];if(color)wanted[dir]=color;}points.sync(h,wanted,"portable");
 for(const [key,v] of [...directions.map((d,i)=>['ct:pt_'+d,m[i]]),['ct:pt_phase',n],['ct:pt_right',r]]){
  try{if(e.getProperty(key)!==v)e.setProperty(key,v);}catch{}
 }
}
function check(b){
 const isHead=b.typeId===HEAD;
 if(!isHead&&b.typeId!==BASE)return;
 const other=neighbor(b,isHead?-1:1);
 if(!other)return;
 if(other.typeId!==(isHead?BASE:HEAD)){
  if(!isHead)forget(b);
  b.setType('minecraft:air');return;
 }
 if(!isHead)ensure(b,other);
}
export function portableComponent(){
 return {
  beforeOnPlayerPlace(e){
   if(e.permutationToPlace.type.id===HEAD||!clearAbove(e.block)){
    e.cancel=true;
    if(e.player)system.run(()=>{try{e.player.onScreenDisplay.setActionBar({translate:'ct.ui.pt_space'})}catch{}});
   }
  },
  onPlace({block:b,previousBlock}){
   if(b.typeId!==BASE||previousBlock?.type.id===BASE)return;
   const h=neighbor(b,1);
   if(!h?.isAir){b.setType('minecraft:air');return;}
   h.setPermutation(BlockPermutation.resolve(HEAD));
   ensure(b,h);
  },
  onBreak({block,brokenBlockPermutation}){
   const id=brokenBlockPermutation.type.id;if(!isPortable(id))return;
   const other=neighbor(block,id===BASE?1:-1);
   const base=id===BASE?block:other;if(base)forget(base);
   if(other?.typeId===(id===BASE?HEAD:BASE))other.setType('minecraft:air');
  },
  onTick({block}){check(block);},
  onNeighborChanged({block}){
   try{const d=block.dimension,p=block.location;system.run(()=>{try{const b=d.getBlock(p);if(b)check(b);}catch{}});}catch{}
  }
 };
}
system.beforeEvents.startup.subscribe(({blockComponentRegistry})=>blockComponentRegistry.registerCustomComponent('ct:portable_pair',portableComponent()));
// Native block ticks handle phase timing. Recover loaded saved optics once,
 // then audit only known entities. A command that removes both halves still
 // receives bounded orphan cleanup, even when no block tick remains.
const pendingOptics=new Map();
function admitPortable(e){
 try{
  if(!e?.isValid||e.typeId!==OPTIC)return;
  const d=e.dimension,p=e.location,b=d.getBlock({x:Math.floor(p.x),y:Math.floor(p.y+.01),z:Math.floor(p.z)});
  if(!b){pendingOptics.set(e.id,e);return;}
  const h=neighbor(b,1);if(!h){pendingOptics.set(e.id,e);return;}
  pendingOptics.delete(e.id);
  if(b.typeId!==BASE||h.typeId!==HEAD){e.remove();return;}
  const key=idOf(b),old=cache.get(key);if(old?.isValid&&old.id!==e.id){e.remove();return;}
  cache.set(key,e);
 }catch{}
}
const watches=typeof world.afterEvents.entityLoad?.subscribe==='function';
function recoverPortable(){
 for(const name of ['overworld','nether','the_end'])try{
  for(const e of world.getDimension(name).getEntities({type:OPTIC}))admitPortable(e);
 }catch{}
}
world.afterEvents.worldLoad?.subscribe(recoverPortable);
if(watches)world.afterEvents.entityLoad.subscribe(({entity})=>{if(entity.typeId===OPTIC)system.run(()=>admitPortable(entity));});
let auditIterator;
system.runInterval(()=>{
 if(!watches&&system.currentTick%80<5)recoverPortable();
 for(let n=0;n<16;n++){
  if(!auditIterator)auditIterator=cache.entries();
  const row=auditIterator.next();if(row.done){auditIterator=undefined;break;}
  const [key,e]=row.value;try{if(!e.isValid){cache.delete(key);continue;}admitPortable(e);if(!e.isValid)cache.delete(key);}catch{cache.delete(key);}
 }
 let count=0;for(const [id,e]of pendingOptics){if(count++>=8)break;pendingOptics.delete(id);admitPortable(e);}
},5);
const dualArmStates=i=>Number.isInteger(i)&&((i>=65&&i<=91)||(i>=92&&i<=111&&(i-96)%5===0)||(i>=112&&i<=119));
export function dualHangerValid(face,above){
 try{if(String(face).toLowerCase()!=="down"||!above)return false;const p=above.permutation;const g=p.getState("ct:rod_group"),i=p.getState("ct:rod_index");return ["ct:pole","ct:pole_slope_foot"].includes(above.typeId)&&dualArmStates(g*15+i);}catch{return false;}
}
system.beforeEvents.startup.subscribe(({blockComponentRegistry})=>blockComponentRegistry.registerCustomComponent("ct:dual_hanger",{beforeOnPlayerPlace(e){let above;try{above=e.block.above();}catch{}if(!dualHangerValid(e.face,above))e.cancel=true;}}));
