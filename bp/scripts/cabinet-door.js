// Animation is thirteen eased block geometry states, not an entity or delayed client pack animation.
// No persistent controller data gets dirtied by a player viewing the form.
import {deferMount} from './defer.js';
export const CABINET_STEP='ct:door_step', CABINET_LAST_STEP=12;
export const CABINET_TRAVEL_TICKS=7;
export function createCabinetDoor({system,world,controllerType,controllerTypes=controllerType?[controllerType]:['ct:controller','ct:controller_large','ct:controller_small'],onSupport=()=>{}}){
 const moving=new Map(), taps=new Map(), types=new Set(controllerTypes);
 const key=(d,p)=>d+'|'+p.x+','+p.y+','+p.z;
 const find=e=>{try{return world.getDimension(e.d).getBlock(e.p);}catch{return undefined;}};
 function stepOf(b){
  try {
   if(!types.has(b?.typeId))return undefined;
   const n=b.permutation.getState(CABINET_STEP);
   return Number.isInteger(n)&&n>=0&&n<=CABINET_LAST_STEP?n:undefined;
  }catch{return undefined;}
 }
 function set(b,n){
  try{b.setPermutation(b.permutation.withState(CABINET_STEP,n));return true;}catch{return false;}
 }
 function playDoor(b,action){
  const variant=b.typeId==='ct:controller_large'?'large':b.typeId==='ct:controller_small'?'small':'standard';
  const pos={x:b.x+.5,y:b.y+.5,z:b.z+.5};
  try{b.dimension.playSound('ct.cabinet.'+variant+'.'+action,pos);}catch{}
 }
 function pump(e){
  e.pending=false;
  if(moving.get(e.key)!==e)return;
  const b=find(e),n=stepOf(b);
  if(n===undefined){
   // Do not keep polling a distant chunk. There is a native block tick when it returns.
   e.motion=undefined;
   moving.delete(e.key);
   return;
  }
  const target=e.want;
  if(n===target){
   e.motion=undefined;
   moving.delete(e.key);
   return;
  }
  // The 13 authored angular poses already ease in/out. Sample that path by the
  // world tick, not the number of callbacks; if the server stalls, catch up once.
  // Start immediately at one pose for tactile response, and reverse from the
  // last actually rendered pose rather than replaying from an endpoint.
  const now=system.currentTick;
  let motion=e.motion;
  if(!motion||motion.target!==target||motion.last!==n){
   const distance=Math.abs(target-n);
   motion=e.motion={start:now,from:n,target,last:n,distance,
    ticks:Math.ceil(distance*CABINET_TRAVEL_TICKS/CABINET_LAST_STEP)};
  }
  const t=Math.min(1,Math.max(0,(now-motion.start)/motion.ticks));
  const step=Math.min(motion.distance,Math.round(1+(motion.distance-1)*t));
  const next=motion.from+Math.sign(motion.target-motion.from)*step;
  if(next===n){schedule(e);return;}
  if(set(b,next)){
   // Positive motion out of its latch and the final re-latch are the only audible edges.
   // Reversing before it seats does not replay the opening sound.
   if(n===0&&next>0)playDoor(b,'open');
   else if(next===0)playDoor(b,'close');
   motion.last=next;
   if(next!==target)schedule(e);
   else{
    e.motion=undefined;
    moving.delete(e.key);
   }
  }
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
  const n=stepOf(b);if(n===undefined)return false;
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
  const wasOpening=e?e.want===CABINET_LAST_STEP:n>=CABINET_LAST_STEP/2;
  const want=wasOpening?0:CABINET_LAST_STEP;
  if(!e){e={d,p,key:k,want,pending:false};moving.set(k,e);}
  else{e.want=want;e.motion=undefined;}
  if(!e.pending)pump(e);
  return true;
 }
 function forget(d,p){moving.delete(key(d,p));}
 function reconcile(b){
  const step=stepOf(b);if(step===undefined)return;
  const e=moving.get(key(b.dimension.id,b));
  if(e){if(!e.pending)pump(e);return;}
  // Preserve a manually opened cabinet. If a reload interrupted animation,
  // settle the in-between state to its nearest endpoint without playing audio.
  if(step!==0&&step!==CABINET_LAST_STEP)set(b,step>=CABINET_LAST_STEP/2?CABINET_LAST_STEP:0);
 }
 function register(registry){
  const refresh=block=>{onSupport(block);reconcile(block);};
  registry.registerCustomComponent('ct:cabinet_door',{
   onPlace:({block})=>deferMount(block),
   onNeighborChanged(e){
    const b=e.block;
    try{const face=b.permutation.getState('minecraft:cardinal_direction'),rear={north:'south',south:'north',east:'west',west:'east'}[face];
     const rows=e.getChanges?.();if(rows&&!rows.some(c=>{const d=String(c.direction).toLowerCase();return d==='down'||b.typeId==='ct:controller_small'&&d===rear;}))return;
    }catch{}
    deferMount(b);
   },
   onNamedTick(e){if(e.name==='xy_city_refresh'&&e.isMine())refresh(e.block);},
   onTick:({block})=>refresh(block)
  });
 }
 return {toggle,isOpen,forget,reconcile,register};
}
