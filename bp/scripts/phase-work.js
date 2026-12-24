import {display,frame,isLaneIndicator,isRailSignal,isWarningBeacon} from './logic.js';
const owned=new WeakMap();
// Immutable topology only. No block handle, world, renderer or saved runtime state is retained.
export function phasePlan(c,entries,faces,powerEpoch,build){
 let prior=owned.get(c);
 if(prior&&prior.rev===c.rev&&prior.powerEpoch===powerEpoch&&prior.entries===entries.length&&
     prior.configPhases===c.phases&&prior.configLamps===c.lamps&&prior.busPriority===c.busPriority&&
     prior.busSeconds===c.busSeconds&&entries.every(([id])=>prior.faces[id]===faces[id]))return prior;
 const live={};
 for(const [id,lamp] of entries)live[id]=lamp.mountFacing===faces[id]?lamp:{...lamp,mountFacing:faces[id]};
 const {phases,lamps}=build(live);
 let total=0,valid=true;
 const ends=phases.map(p=>{
  if(![p.green,p.yellow,p.red].every(x=>Number.isInteger(x)&&x>=0))valid=false;
  total+=(p.green+p.yellow+p.red)*20;return total;
 });
 const index=new Map(phases.map((p,i)=>[p,i]));
 prior={rev:c.rev,powerEpoch,busPriority:c.busPriority,busSeconds:c.busSeconds,configPhases:c.phases,
  configLamps:c.lamps,entries:entries.length,faces,live,phases,lamps,total,ends,valid,index,
  lookup:{scheduled:new Set(phases.flatMap(p=>p.lamps))},displayed:new Map()};
 owned.set(c,prior);return prior;
}
export const invalidatePhasePlan=c=>owned.delete(c);
export function phaseFrame(timed,tick,plan){
 if(timed.waveHold||timed.powerOff||!timed.running||!timed.phases.length||tick<timed.start||
    !plan.valid||!(plan.total>0))return frame(timed,tick);
 let elapsed=(tick-timed.start)%plan.total;
 if(!Number.isFinite(elapsed))return frame(timed,tick);
 let lo=0,hi=plan.ends.length-1;
 while(lo<hi){const mid=(lo+hi)>>1;if(elapsed<plan.ends[mid])hi=mid;else lo=mid+1;}
 const phase=timed.phases[lo];elapsed-=lo?plan.ends[lo-1]:0;
 const green=phase.green*20,yellow=phase.yellow*20;
 return elapsed<green?{segment:'green',phase,elapsed}:
  elapsed<green+yellow?{segment:'yellow',phase,elapsed:elapsed-green}:
  {segment:'red',phase,elapsed:elapsed-green-yellow};
}
export function phaseDisplay(plan,timed,f,id,l,calculate=display){
 // These are independently timed at world/device tick precision. Do not
 // quantize. The normal five-tick refresh still invokes each every pass.
 if(isLaneIndicator(l.type)||isRailSignal(l.type)||isWarningBeacon(l.type))
  return calculate(timed,f,id,l);
 const elapsed=f.elapsed??0,phaseIndex=plan.index.get(f.phase)??-1;
 // Ordinary signal boundaries occur on 10 tick multiples (countdown on 20).
 // Green-wave red extension may introduce a fractional-second timer offset.
 const unit=timed.waveWait&&timed.waveWait%20!==0||!plan.valid?elapsed:Math.floor(elapsed/10);
 const signature=[phaseIndex,f.segment,timed.powerOff?1:0,timed.waveHold?1:0,timed.waveWait??0,unit].join(':');
 if(signature!==plan.signature){
  plan.signature=signature;
  plan.displayed.clear();
  // The fallback auto timer direction depends on phase and segment, not
  // on the elapsed tick. Never reuse it across a phase/segment change.
  const laneKey=phaseIndex+':'+f.segment;
  if(laneKey!==plan.lookup.timerFrame){
   plan.lookup.timerFrame=laneKey;plan.lookup.timers=undefined;
  }
 }
 if(!plan.displayed.has(id))plan.displayed.set(id,calculate(timed,f,id,l));
 return plan.displayed.get(id);
}
