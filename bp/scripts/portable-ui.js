import {world,system,BlockPermutation,BlockTypes} from '@minecraft/server';
import {createPortablePoints} from './portable-points.js';
import {MOTOR_GREEN_FLASH_TICKS,motorGreenFlashOff} from './logic.js';
import {PORTABLE_TOP,portableTopHasClearance,syncPortableTop,removePortableTop,validatePortableTop} from './portable-top.js';
const points=createPortablePoints((id,states)=>BlockPermutation.resolve(id,states),()=>system.currentTick);
const BASE='ct:portable_signal', HEAD='ct:portable_head';
const directions=['south','east','north','west'];
export const isPortable=t=>t===BASE||t===HEAD;
const isPortablePart=t=>isPortable(t)||t===PORTABLE_TOP;
const read=(b,k)=>b.permutation.getState('ct:pt_'+k);
const OPTIC='ct:portable_optics';
const CONFIG='ct:pt_config', AUTO=27, OFF=28, FLASH=29, OFF_FLASH=30;
function neighbor(b,dy){
 try{return b.offset({x:0,y:dy,z:0})}catch{return undefined}
}
function clearAbove(b){
 const h=neighbor(b,1);
 if(!h?.isAir||!portableTopHasClearance(b))return false;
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
const STORE='ct:portable_config/';
const DEFAULT_TIMING=Object.freeze([15,7,3,2,15,7,3,2]);
const cache=new Map(), records=new Map(), storedIds=new Set(), flashing=new Map(), verified=new Map();
const idOf=b=>b.dimension.id+'|'+b.x+','+b.y+','+b.z;
const validNumber=n=>Number.isInteger(n)&&n>=1&&n<=180;
export function timingNumber(s){return /^\d{1,3}$/.test(String(s).trim())&&validNumber(Number(s))?Number(s):null;}
const validTiming=t=>Array.isArray(t)&&t.length===8&&t.every(validNumber);
const validConfig=n=>Number.isInteger(n)&&n>=0&&n<=OFF_FLASH;
const isPowered=cfg=>cfg!==OFF&&cfg!==OFF_FLASH;
const isFlashing=cfg=>cfg===FLASH||cfg===OFF_FLASH;
const configFor=(power,flash)=>power?(flash?FLASH:AUTO):(flash?OFF_FLASH:OFF);
const restartEpoch=(m,timing)=>Math.floor(world.getAbsoluteTime()/20)+1+Math.max(...[0,1].filter(axis=>activeAxis(m,axis)).map(axis=>timing[axis*4+3]),1);
const entityConfig=e=>{try{const n=e?.getProperty(CONFIG);return validConfig(n)?n:AUTO;}catch{return AUTO;}};
function decodeRecord(raw){
 try{const r=JSON.parse(raw);if(validConfig(r.cfg)&&validTiming(r.timing)&&Number.isSafeInteger(r.epoch)&&r.epoch>=0&&Number.isSafeInteger(r.rev)&&r.rev>=0)return r;}catch{}
 return undefined;
}
function record(b,e){
 const id=idOf(b);if(records.has(id))return records.get(id);
 const old=decodeRecord(world.getDynamicProperty(STORE+id));
 const cfg=old?.cfg??entityConfig(e),r=old??{cfg,timing:[...DEFAULT_TIMING],epoch:0,rev:0};
 // Legacy manual colors are retired: restart safely with all-red while
 // preserving the previous directional configuration and timing values.
 if(cfg<AUTO){const h=neighbor(b,1),m=h?.typeId===HEAD?modes(b,h):[0,0,0,0];const migrated={...r,cfg:AUTO,epoch:restartEpoch(m,r.timing),rev:r.rev+1};saveRecord(b,migrated);return migrated;}
 if(old){storedIds.add(id);}else if(cfg!==AUTO){saveRecord(b,r);}
 records.set(id,r);return r;
}
function saveRecord(b,r){
 const id=idOf(b);
 world.setDynamicProperty(STORE+id,JSON.stringify(r));records.set(id,r);storedIds.add(id);
}
function clearRecord(b){const id=idOf(b);records.delete(id);storedIds.delete(id);world.setDynamicProperty(STORE+id,undefined);}
const sides=(m,axis)=>[m[axis],m[axis+2]];
export const activeAxis=(m,axis)=>sides(m,axis).some(v=>v!==4);
export const leftAxis=(m,axis)=>sides(m,axis).some(v=>v===1||v===2);
export function portablePlan(m,timing=DEFAULT_TIMING){
 const seq=[];
 for(let axis=0;axis<2;axis++){
  if(!activeAxis(m,axis))continue;
  const i=axis*4,[green,left,yellow,red]=timing.slice(i,i+4),n=9+axis*4,r=6+axis*2;
  seq.push([green,n,r],[yellow,n+1,r+1],[red,17,0]);
  if(leftAxis(m,axis))seq.push([left,n+2,0],[yellow,n+3,0],[red,17,0]);
 }
 return seq;
}
export function timingSummary(m,timing=DEFAULT_TIMING){
 const period=portablePlan(m,timing).reduce((s,a)=>s+a[0],0);
 return {period,axes:[0,1].map(axis=>{
  const i=axis*4,active=activeAxis(m,axis),left=leftAxis(m,axis);
  return {active,left,throughRed:active?period-timing[i]-timing[i+2]:null,leftRed:left?period-timing[i+1]-timing[i+2]:null};
 })};
}
// One phase clock supplies both phase indexes and the exact green clearance.
// The flashing deadline is a half-second or phase boundary, never extra green time.
function cycleFrame(m,ticks,timing=DEFAULT_TIMING,epoch=0){
 const seq=portablePlan(m,timing),period=seq.reduce((s,a)=>s+a[0],0)*20,start=epoch*20;
 if(!period)return {n:17,r:0,greenOff:false,next:Infinity};
 if(ticks<start)return {n:17,r:0,greenOff:false,next:start};
 let elapsed=(ticks-start)%period;
 for(const [duration,n,r] of seq){
  const length=duration*20;
  if(elapsed<length){
   const left=length-elapsed,end=ticks+left,green=n===9||n===11||n===13||n===15;
   const greenOff=green&&motorGreenFlashOff(left);
   const next=green?(left>MOTOR_GREEN_FLASH_TICKS?end-MOTOR_GREEN_FLASH_TICKS:Math.min(end,(Math.floor(ticks/10)+1)*10)):end;
   return {n,r,greenOff,next};
  }
  elapsed-=length;
 }
 return {n:17,r:0,greenOff:false,next:Infinity};
}
export function cycle(m,ticks,timing=DEFAULT_TIMING,epoch=0){
 const {n,r}=cycleFrame(m,ticks,timing,epoch);return [n,r];
}
// Existing automatic-timing callers retain their API; manual colors are retired.
export function applyPortable(b,h,m,n,right,automatic=n>=9,timing=undefined){
 return automatic===true&&applyPortableControls(b,h,m,true,false,timing);
}
export function portableOpticalFrame(m,ticks,timing=DEFAULT_TIMING,epoch=0,cfg=AUTO){
 // Power and yellow flashing don't run the green clearance.
 if(!isPowered(cfg))return {n:18,r:10,greenOff:false,next:Infinity};
 if(isFlashing(cfg)){
  const bright=Math.floor(ticks/10)%2===0;
  return {n:bright?4:18,r:bright?1:10,greenOff:false,next:(Math.floor(ticks/10)+1)*10};
 }
 return cycleFrame(m,ticks,timing,epoch);
}
export function portableOutput(m,ticks,timing=DEFAULT_TIMING,epoch=0,cfg=AUTO){
 const {n,r}=portableOpticalFrame(m,ticks,timing,epoch,cfg);return [n,r];
}
export function applyPortableControls(b,h,m,power,flash,timing=undefined){
 if(b?.typeId!==BASE||h?.typeId!==HEAD||m.length!==4||m.some(i=>!Number.isInteger(i)||i<0||i>=upper.length))return false;
 if(typeof power!=='boolean'||typeof flash!=='boolean')return false;
 const e=opticAt(b);if(!e)return false;
 const c=configFor(power,flash),old=record(b,e),nextTiming=timing??old.timing;
 if(!validTiming(nextTiming))return false;
 const sameModes=modes(b,h).join()===m.join(),sameTiming=old.timing.join()===nextTiming.join();
 if(c===old.cfg&&sameModes&&sameTiming)return true;
 // Restoring power, leaving yellow flashing or timing edits start all-red.
 const epoch=c===AUTO?restartEpoch(m,nextTiming):old.epoch;
 update(h,states(m,i=>upper[i]));
 update(b,states(m,i=>lower[i]));
 saveRecord(b,{cfg:c,timing:[...nextTiming],epoch,rev:old.rev+1});
 if(e.getProperty(CONFIG)!==c)e.setProperty(CONFIG,c);
 ensure(b,h);
 return true;
}
// Base is the only phase writer. Entities have no AI/collision/physics.
// Native block tick remains load-aware and recreates only missing optics.
function forget(b){const k=idOf(b);flashing.delete(k);cache.delete(k);verified.delete(k);clearRecord(b);points.clear(b);const e=opticAt(b);if(e)try{e.remove();}catch{}}
function pairAt(id){
 try{
  const [dim,xyz]=id.split('|'),[x,y,z]=xyz.split(',').map(Number);
  const d=world.getDimension(dim),b=d.getBlock({x,y,z}),h=b&&neighbor(b,1);
  return b?.typeId===BASE&&h?.typeId===HEAD?[b,h]:undefined;
 }catch{return undefined;}
}
function ensure(b,h,verify=false){
 const k=idOf(b),now=system.currentTick;let e=cache.get(k);
 try{if(!e?.isValid||e.dimension.id!==b.dimension.id||Math.hypot(e.location.x-b.x-.5,e.location.y-b.y,e.location.z-b.z-.5)>.1)e=undefined;}catch{e=undefined;}
 // A cached Entity can remain valid briefly after it leaves the active
 // entity index. Check at phase deadlines and bounded periodic maintenance.
 if(e&&(verify||now-(verified.get(k)??-Infinity)>=40)){
  const actual=opticAt(b);verified.set(k,now);
  if(actual?.id!==e.id){
   if(!actual)try{if(e.isValid)e.remove();}catch{}
   e=actual;cache.delete(k);
  }
 }
 if(!e){e=opticAt(b,true);if(!e){flashing.set(k,world.getAbsoluteTime()+10);cache.delete(k);verified.delete(k);points.update(b,null,18,10);return;}cache.set(k,e);verified.set(k,now);}
 else cache.set(k,e);
 const m=modes(b,h);if(m.includes(-1)){points.update(b,null,18,10);return;}
 const rec=record(b,e),c=rec.cfg,{n,r,greenOff,next}=portableOpticalFrame(m,world.getAbsoluteTime(),rec.timing,rec.epoch,c);
 if(Number.isFinite(next))flashing.set(k,next);else flashing.delete(k);
 if(e.getProperty(CONFIG)!==c)e.setProperty(CONFIG,c);
 points.update(b,m,n,r,greenOff);
 for(const [key,v] of [...directions.map((d,i)=>['ct:pt_'+d,m[i]]),['ct:pt_phase',n],['ct:pt_right',r],['ct:pt_green_off',greenOff]]){
  try{if(e.getProperty(key)!==v)e.setProperty(key,v);}catch{}
 }
}
function check(b){
 if(b.typeId===PORTABLE_TOP){validatePortableTop(b);return;}
 const isHead=b.typeId===HEAD;
 if(!isHead&&b.typeId!==BASE)return;
 const other=neighbor(b,isHead?-1:1);
 if(!other)return;
 if(other.typeId!==(isHead?BASE:HEAD)){
  if(!isHead)forget(b);
  removePortableTop(isHead?other:b);
  b.setType('minecraft:air');return;
 }
 if(!isHead){syncPortableTop(b,other);ensure(b,other);}
 else syncPortableTop(other,b);
}
export function portableComponent(){
 return {
  beforeOnPlayerPlace(e){
   if(e.permutationToPlace.type.id===HEAD||e.permutationToPlace.type.id===PORTABLE_TOP||!clearAbove(e.block)){
    e.cancel=true;
    if(e.player)system.run(()=>{try{e.player.onScreenDisplay.setActionBar({translate:'ct.ui.pt_space'})}catch{}});
   }
  },
  onPlace({block:b,previousBlock}){
   if(b.typeId===PORTABLE_TOP){validatePortableTop(b);return;}
   if(b.typeId!==BASE||previousBlock?.type.id===BASE)return;
   const h=neighbor(b,1);
   if(!h?.isAir||!portableTopHasClearance(b)){b.setType('minecraft:air');return;}
   clearRecord(b);
   h.setPermutation(BlockPermutation.resolve(HEAD));
   syncPortableTop(b,h);
   saveRecord(b,{cfg:OFF,timing:[...DEFAULT_TIMING],epoch:0,rev:0});
   ensure(b,h);
  },
  onBreak({block,brokenBlockPermutation,BlockTypes}){
   const id=brokenBlockPermutation.type.id;if(!isPortable(id))return;
   const other=neighbor(block,id===BASE?1:-1);
   const base=id===BASE?block:other;if(base){removePortableTop(base);forget(base);}
   if(other?.typeId===(id===BASE?HEAD:BASE))other.setType('minecraft:air');
  },
  onTick({block}){check(block);},
  onNeighborChanged({block}){
   try{const d=block.dimension,p=block.location;system.run(()=>{try{const b=d.getBlock(p);if(b)check(b);}catch{}});}catch{}
  }
 };
}
// Shared lamp lifecycle: the required main pack owns callbacks and saved data.
 // The optional portable pack uses this same component, so a main-only world
 // never registers a component for blocks it does not contain.
export function lampLifecycleComponent(ordinary){
 const portable=portableComponent();
 return {
  beforeOnPlayerPlace(e){if(isPortablePart(e.permutationToPlace.type.id))portable.beforeOnPlayerPlace(e);},
  onPlace(e){if(isPortablePart(e.block.typeId))portable.onPlace(e);else ordinary.onPlace(e);},
  onBreak(e){if(isPortablePart(e.brokenBlockPermutation.type.id))portable.onBreak(e);},
  onTick(e){if(isPortablePart(e.block.typeId))portable.onTick(e);else ordinary.onTick(e);},
  onNeighborChanged(e){if(isPortablePart(e.block.typeId))portable.onNeighborChanged(e);}
 };
}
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
  if(b.typeId!==BASE||h.typeId!==HEAD){points.clear(b);clearRecord(b);e.remove();return;}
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
world.afterEvents.worldLoad?.subscribe(()=>{
 recoverPortable();
 if(!BlockTypes.get(BASE))return;
 for(const id of world.getDynamicPropertyIds())if(id.startsWith(STORE))storedIds.add(id.slice(STORE.length));
});
// Clean records for command-removed devices, even when their optical proxy
// was independently killed. Do not touch unavailable/unloaded blocks.
let recordAudit;
system.runInterval(()=>{
 if(!BlockTypes.get(BASE))return;
 for(let count=0;count<8;count++){
  if(!recordAudit)recordAudit=storedIds.values();
  const row=recordAudit.next();if(row.done){recordAudit=undefined;break;}
  const id=row.value;
  try{
   const [dim,xyz]=id.split('|'),[x,y,z]=xyz.split(',').map(Number);
   const d=world.getDimension(dim),b=d.getBlock({x,y,z}),h=d.getBlock({x,y:y+1,z});
   if(b&&h&&(b.typeId!==BASE||h.typeId!==HEAD)){points.clear(b);removePortableTop(b);clearRecord(b);}
  }catch{}
 }
},100);
if(watches)world.afterEvents.entityLoad.subscribe(({entity})=>{if(entity.typeId===OPTIC)system.run(()=>admitPortable(entity));});
let auditIterator;
system.runInterval(()=>{
 if(!watches&&system.currentTick%80<5)recoverPortable();
 for(let n=0;n<16;n++){
  if(!auditIterator)auditIterator=cache.entries();
  const row=auditIterator.next();if(row.done){auditIterator=undefined;break;}
  const [key,e]=row.value;try{
   if(e.isValid)admitPortable(e);
   if(e.isValid)continue;
  }catch{}
  cache.delete(key);verified.delete(key);points.release(key);
  const pair=pairAt(key);if(pair){ensure(...pair,true);}else{flashing.delete(key);records.delete(key);}
 }
 let count=0;for(const [id,e]of pendingOptics){if(count++>=8)break;pendingOptics.delete(id);admitPortable(e);}
},5);
// A single absolute-world clock drives both yellow and terminal green flashes.
// Native block ticks repair loaded devices; the half-tick queue reads blocks
// only when their next phase/flash deadline is reached (steady phases do no work).
let flashHalf=-1;
system.runInterval(()=>{
 if(!flashing.size){flashHalf=-1;return;}
 const ticks=world.getAbsoluteTime(),half=Math.floor(ticks/10);if(half===flashHalf)return;flashHalf=half;
 for(const [id,due] of flashing){
  if(ticks<due)continue;
  try{
   const pair=pairAt(id);if(pair)ensure(...pair,true);else{flashing.delete(id);verified.delete(id);}
  }catch{flashing.delete(id);verified.delete(id);}
 }
},1);

function showSummary(form,m,timing,label){
 const {period,axes}=timingSummary(m,timing);
 form.text(label('cycle',period));
 for(let axis=0;axis<2;axis++){
  const a=axes[axis];if(!a.active)continue;
  const side=label(axis?'axis_ew':'axis_ns');
  form.text(label('through_red',side,a.throughRed));
  if(a.left)form.text(label('left_red',side,a.leftRed));
 }
}
async function editPortableTiming(player,Menu,label,m,timing,asString,fail){
 const form=new Menu(player,label('timing')).text(label('timing_hint'));
 const values=[...timing],fields=[];
 for(let axis=0;axis<2;axis++){
  if(!activeAxis(m,axis))continue;
  form.section(label(axis?'axis_ew':'axis_ns'));
  for(const [k,name] of [[0,'through_green'],[1,'left_green'],[2,'yellow_time'],[3,'all_red_time']]){
   if(k===1&&!leftAxis(m,axis))continue;
   const i=axis*4+k,v=asString(values[i]);form.field(label(name),v);fields.push([i,v]);
  }
 }
 form.section(label('timing_summary'));
 showSummary(form,m,values,label);
 if(await form.action('uiSave').show()!=='uiSave')return;
 for(const [i,v] of fields){const n=timingNumber(v.getData());if(n===null)throw fail('pt_invalid');values[i]=n;}
 const confirm=new Menu(player,label('timing_summary')).text(label('timing_confirm'));
 showSummary(confirm,m,values,label);
 if(await confirm.action('uiSave').show()!=='uiSave')return;
 return values;
}
export async function portableUI({player,b,Menu,tr,fail,traffic,asString}){
 const base=b.typeId===HEAD?neighbor(b,-1):b,h=neighbor(base,1);
 if(base?.typeId!==BASE||h?.typeId!==HEAD)throw fail('stale');
 const optic=opticAt(base);if(!optic)throw fail('stale');
 const m=modes(base,h), saved=record(base,optic);
 const label=(k,...args)=>tr('pt_'+k,...args),choices=keys=>keys.map((key,i)=>[i,label(key)]);
 const form=new Menu(player,label('name')).text(label('hint'));
 const pick=directions.map((d,i)=>form.select(label(d),choices(['round','full','ls','sr','off']),m[i]));
 form.section(label('timing_summary'),false);showSummary(form,m,saved.timing,label);
 form.action('ptTiming',label('timing'));
 const power=form.toggle(tr('masterPower'),isPowered(saved.cfg));
 const flash=form.toggle(tr('flashMode'),isFlashing(saved.cfg));
 const action=await form.action('uiSave').show();
 if(!['uiSave','ptTiming'].includes(action))return;
 const next=pick.map(f=>f());
 let timing=saved.timing;
 if(action==='ptTiming'){timing=await editPortableTiming(player,Menu,label,next,timing,asString,fail);if(!timing)return;}
 if(!traffic.canUse(player))throw fail('trafficDenied');
 if(base.typeId!==BASE||h.typeId!==HEAD||modes(base,h).join()!==m.join()||
  opticAt(base)?.id!==optic.id||record(base,optic).rev!==saved.rev)throw fail('stale');
 if(!applyPortableControls(base,h,next,power.getData(),flash.getData(),timing))throw fail('stale');
}
