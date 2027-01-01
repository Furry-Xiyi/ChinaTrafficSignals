// A transient client-interpolated door leaf is used only in motion; the static cabinet remains a block.
// No persistent controller data gets dirtied by a player viewing the form.
import {deferMount} from './defer.js';
import {sameEmptyChange} from './slope-kit/cache.js';
export const CABINET_STEP='ct:door_step', CABINET_LAST_STEP=12;
export const CABINET_TRAVEL_TICKS=7;
const VISUAL='ct:cabinet_door_visual', MOVING_CLOSE=13,MOVING_OPEN=14,SETTLE_TICKS=2,HANDOFF_TICKS=5;
// Facing is a discrete copy of the static block transformation; the actor itself stays at yaw zero.
const facing={north:0,east:1,south:2,west:3};
const endAngle=b=>b.typeId==='ct:controller_large'?81:87;
const angle=(b,n)=>n===CABINET_LAST_STEP?endAngle(b):0;
// Hidden states carry the committed ORIGIN collision, not the destination.
const movingStep=origin=>origin===CABINET_LAST_STEP?MOVING_OPEN:MOVING_CLOSE;
const destination=n=>n===MOVING_OPEN?CABINET_LAST_STEP:0;
const unit=x=>Math.min(1,Math.max(0,x));
const ease=t=>t*t*(3-2*t);
const currentAngle=(v,t)=>v.from+(v.to-v.from)*ease(unit((t-v.start)/v.ticks));
const visualErrors=new Set();
function reportVisualError(error){const message=String(error);if(!visualErrors.has(message)){visualErrors.add(message);console.warn('[ChinaTraffic] cabinet door visual: '+message);}}
const removeVisual=e=>{try{if(e?.visual?.actor?.isValid)e.visual.actor.remove();}catch{}if(e)e.visual=undefined;};
export function createCabinetDoor({system,world,controllerType,controllerTypes=controllerType?[controllerType]:['ct:controller','ct:controller_large','ct:controller_small'],onSupport=()=>{},onStateChange=()=>{}}){
 const moving=new Map(), handoffs=new Map(), taps=new Map(), types=new Set(controllerTypes);
 const key=(d,p)=>d+'|'+p.x+','+p.y+','+p.z;
 const find=e=>{try{return world.getDimension(e.d).getBlock(e.p);}catch{return undefined;}};
 function stepOf(b){
  try {
   if(!types.has(b?.typeId))return undefined;
   const n=b.permutation.getState(CABINET_STEP);
   return Number.isInteger(n)&&n>=0&&n<=MOVING_OPEN?n:undefined;
  }catch{return undefined;}
 }
 function set(b,n){
  try{b.setPermutation(b.permutation.withState(CABINET_STEP,n));onStateChange(b);return true;}catch{return false;}
 }
 function playDoor(b,action){
  const variant=b.typeId==='ct:controller_large'?'large':b.typeId==='ct:controller_small'?'small':'standard';
  const pos={x:b.x+.5,y:b.y+.5,z:b.z+.5};
  try{b.dimension.playSound('ct.cabinet.'+variant+'.'+action,pos);}catch{}
 }
 function anchor(b){
  const perm=b.permutation,face=perm.getState('minecraft:cardinal_direction');
  if(!Number.isInteger(facing[face]))return;
  const seat=perm.getState('ct:slope_seat')??0,variant=b.typeId==='ct:controller_large'?1:b.typeId==='ct:controller_small'?(perm.getState('ct:cabinet_pole_mount')?3:2):0;
  return {face,seat,variant,signature:face+','+seat+','+variant};
 }
 function duration(from,to,b){return Math.max(1,Math.ceil(CABINET_TRAVEL_TICKS*Math.abs(to-from)/endAngle(b)));}
 function visualStart(e,b,n){
  const a=anchor(b);if(!a)return false;
  let actor;
  try{
   const from=angle(b,n),to=angle(b,e.want),ticks=duration(from,to,b);
   const h=handoffs.get(e.key);
   if(h){handoffs.delete(e.key);if(h.visual?.actor?.isValid&&h.visual.signature===a.signature)actor=h.visual.actor;else removeVisual(h);}
   if(!actor)actor=b.dimension.spawnEntity(VISUAL,{x:b.x+.5,y:b.y-a.seat/8,z:b.z+.5},{initialRotation:0});
   actor.setProperty('ct:door_variant',a.variant);
   actor.setProperty('ct:door_facing',facing[a.face]);
   actor.setProperty('ct:door_from',from);
   actor.setProperty('ct:door_target',to);
   actor.setProperty('ct:door_duration',ticks/20);
   if(!set(b,movingStep(e.origin)))throw Error('cabinet visual state');
   actor.setProperty('ct:door_ready',true);
   e.visual={actor,signature:a.signature,from,to,ticks,start:system.currentTick};
   if(n===0&&e.want>0)playDoor(b,'open');
   return true;
  }catch(error){
   reportVisualError(error);
   try{if(actor?.isValid)actor.remove();}catch{}
   if(stepOf(b)>=MOVING_CLOSE)set(b,n);
   return false;
  }
 }
 function visualRetarget(e,b){
  const v=e.visual,a=anchor(b);
  if(!v?.actor?.isValid||a?.signature!==v.signature)return false;
  try{
   const now=system.currentTick,from=currentAngle(v,now),to=angle(b,e.want),ticks=duration(from,to,b);
   if(stepOf(b)!==movingStep(e.origin))return false;
   v.actor.setProperty('ct:door_from',from);
   v.actor.setProperty('ct:door_duration',ticks/20);
   v.actor.setProperty('ct:door_target',to);
   e.visual={...v,from,to,ticks,start:now};return true;
  }catch{return false;}
 }
 function finishVisual(e,b){
  if(!set(b,e.want))return false;
  if(e.want===0&&e.origin!==0||e.want===0&&e.visual)playDoor(b,'close');
  else if(e.want>0&&!e.visual&&e.origin===0)playDoor(b,'open');
  e.motion=undefined;moving.delete(e.key);
  if(e.visual?.actor?.isValid){
   handoffs.set(e.key,e);
   system.runTimeout(()=>{if(handoffs.get(e.key)!==e)return;handoffs.delete(e.key);removeVisual(e);},HANDOFF_TICKS);
  }else removeVisual(e);
  return true;
 }
 function pump(e){
  e.pending=false;
  if(moving.get(e.key)!==e)return;
  const b=find(e),n=stepOf(b);
  if(n===undefined){
   // Do not keep polling a distant chunk. There is a native block tick when it returns.
   e.motion=undefined;
   removeVisual(e);
   moving.delete(e.key);
   return;
  }
  if(e.visual){
   const v=e.visual;
   if(n!==movingStep(e.origin)||!v.actor?.isValid||anchor(b)?.signature!==v.signature||system.currentTick>=v.start+v.ticks+SETTLE_TICKS){
    if(!finishVisual(e,b))schedule(e);
   }else schedule(e);
   return;
  }
  // Missing/failed visual: commit only a valid endpoint, never write intermediate poses.
  if(!finishVisual(e,b))schedule(e);
 }

 function schedule(e){
  if(e.pending)return;
  e.pending=true;
  system.runTimeout(()=>pump(e),1);
 }
 function isOpen(b){
  const n=stepOf(b);if(n!==CABINET_LAST_STEP)return false;
  const e=moving.get(key(b.dimension.id,b));return !e||e.want===CABINET_LAST_STEP;
 }
 function toggle(b,{playerId,touch=false}={}){
  let n=stepOf(b);if(n===undefined)return false;
  const d=b.dimension.id,p={x:b.x,y:b.y,z:b.z},k=key(d,p);
  const tap=playerId===undefined?undefined:k+'|'+playerId;
  const now=system.currentTick;
  const last=tap===undefined?undefined:taps.get(tap);
  // A touchscreen can send another first-use while this tap is still moving the door.
  // Keep the first target until the animation has time to complete. Repeated callbacks
  // never extend the window, and keyboard/controller reversals still work on later ticks.
  if(tap!==undefined){
   if(last!==undefined&&now<=last)return false;
   const until=now+(touch?CABINET_TRAVEL_TICKS+2:0);
   taps.set(tap,until);
   system.runTimeout(()=>{if(taps.get(tap)===until)taps.delete(tap);},until-now+1);
  }
  let e=moving.get(k);
  if(!e&&n>=MOVING_CLOSE){n=destination(n);if(!set(b,n))return false;}
  // Historical 1..11 can only be recovered if the engine exposes the value.
  if(!e&&n!==0&&n!==CABINET_LAST_STEP){n=n>=CABINET_LAST_STEP/2?CABINET_LAST_STEP:0;if(!set(b,n))return false;}
  const wasOpening=e?e.want===CABINET_LAST_STEP:n>=CABINET_LAST_STEP/2;
  const want=wasOpening?0:CABINET_LAST_STEP;
  if(!e){e={d,p,key:k,want,origin:n,pending:false};moving.set(k,e);}
  else{e.want=want;e.motion=undefined;}
  if(e.visual){
   if(!visualRetarget(e,b)){removeVisual(e);if(!finishVisual(e,b))schedule(e);return true;}
  }else visualStart(e,b,n);
  if(!e.pending)pump(e);
  return true;
 }
 function forget(d,p){const k=key(d,p);removeVisual(moving.get(k));moving.delete(k);removeVisual(handoffs.get(k));handoffs.delete(k);}
 function reconcile(b){
  const step=stepOf(b);if(step===undefined)return;
  const e=moving.get(key(b.dimension.id,b));
  if(e){if(!e.pending)pump(e);return;}
  // Preserve a manually opened cabinet. If a reload interrupted animation,
  // settle the in-between state to its nearest endpoint without playing audio.
  if(step>=MOVING_CLOSE){set(b,destination(step));return;}
  if(step!==0&&step!==CABINET_LAST_STEP)set(b,step>=CABINET_LAST_STEP/2?CABINET_LAST_STEP:0);
 }
 function register(registry){
  const refresh=block=>{onSupport(block);reconcile(block);onStateChange(block);};
  registry.registerCustomComponent('ct:cabinet_door',{
   onPlace:({block})=>deferMount(block),
   onNeighborChanged(e){
    const b=e.block;
    try{const face=b.permutation.getState('minecraft:cardinal_direction'),rear={north:'south',south:'north',east:'west',west:'east'}[face];
     const rows=e.getChanges?.();if(rows&&!rows.some(c=>{const d=String(c.direction).toLowerCase();return !sameEmptyChange(c)&&(d==='down'||b.typeId==='ct:controller_small'&&d===rear);}))return;
    }catch{}
    deferMount(b);
   },
   onNamedTick(e){if(e.name==='xy_city_refresh'&&e.isMine())refresh(e.block);},
   onTick:({block})=>refresh(block)
  });
 }
 return {toggle,isOpen,forget,reconcile,register};
}
