import {key,within,isLamp,isWarningBeacon,isLaneIndicator,RAIL_CROSSING,TRAM_SIGNAL,withBusPriority,getSignalDirection} from './logic.js';

export const SMALL='ct:controller_small', MEDIUM='ct:controller', LARGE='ct:controller_large';
export const MAX_JUNCTIONS=10;
// Optional equipment. Only blocks with the agreed boolean state are offered.
export const monitorState='ct:monitor_active';
export const monitoringDevices=new Map([
 ['ct:capture_camera','capture'],['ct:ptz_dome','dome'],['ct:camera_fill_light','fill'],
 ['ct:dual_capture_camera','dual'],['ct:traffic_flow_radar','radar'],['ct:camera_ir_illuminator','ir'],
 ['ct:fill_single_camera','fill_single_camera'],['ct:fill_dual_camera','fill_dual_camera'],['ct:fill_single_camera_ir','fill_single_camera_ir'],['ct:fill_dual_camera_ir','fill_dual_camera_ir']
]);
export function cabinetDeviceKind(type){
 if(isWarningBeacon(type))return 'beacon';
 if(type===RAIL_CROSSING)return 'crossing';
 if(type===TRAM_SIGNAL)return 'tram';
 if(isLaneIndicator(type))return type==='ct:lane_double'?'dualLane':'lane';
 return monitoringDevices.get(type);
}
export function canBind(cabinet,type){
 if(cabinet===SMALL)return !!cabinetDeviceKind(type);
 return (cabinet===MEDIUM||cabinet===LARGE)&&(isLamp(type)||monitoringDevices.has(type));
}

const approach={north:'south',east:'west',south:'north',west:'east'};
const mod=(x,n)=>((x%n)+n)%n;
const seconds=p=>p.green+p.yellow+p.red;
export const period=c=>withBusPriority(c).phases.reduce((n,p)=>n+seconds(p),0);
export function validRoster(id,w){
 return !!w&&Object.hasOwn(approach,w.direction)&&Number.isInteger(w.cycle)&&w.cycle>0&&w.cycle<=9999&&
  Array.isArray(w.nodes)&&w.nodes.length>=2&&w.nodes.length<=MAX_JUNCTIONS&&
  w.nodes.every(n=>typeof n?.id==='string'&&Number.isInteger(n.offset)&&n.offset>=0&&n.offset<w.cycle)&&
  w.nodes.some(n=>n.id===id)&&new Set(w.nodes.map(n=>n.id)).size===w.nodes.length;
}
// Inspect the effective local schedule including all bus leads. Direction denotes
// travel, so the approaching driver sees a through head facing the opposite way.
export function waveSchedule(c,faces){
 const green={};
 let elapsed=0;
 for(const p of withBusPriority(c).phases){
  for(const k of p.lamps)if(faces[k]&&['straight','round'].includes(getSignalDirection(c.lamps[k])))green[faces[k]]??=elapsed;
  elapsed+=seconds(p);
 }
 return {green,cycle:elapsed};
}
export function validateWave(id,w,boxes,lookup,claims){
 const host=boxes.get(id);
 if(!host||!validRoster(id,w))return 'waveInvalid';
 const targets=[];
 for(const n of w.nodes){
  const c=boxes.get(n.id);
  if(!c||key(c.d,c.p)!==n.id||c.d!==host.d||!within(host.p,c.p)||n.owner!==c.owner)return 'waveUnavailable';
  const data=lookup(n.id,c);
  if(!data||data.type!==n.type||(n.id===id?data.type!==LARGE:![MEDIUM,LARGE].includes(data.type)))return 'waveUnavailable';
  if(claims(n.id,id))return 'waveConflict';
  if(c.powerOff||c.flashYellow||!c.running||!data.ready)return 'wavePaused';
  const schedule=data.schedule??waveSchedule(c,data.faces);
  if(schedule.cycle!==w.cycle)return 'waveMismatch';
  const anchor=schedule.green[approach[w.direction]];
  if(anchor===undefined)return 'waveNoApproach';
  targets.push([n.id,{base:c.start,cycle:w.cycle*20,epoch:host.start+20*(n.offset-anchor)}]);
 }
 return targets;
}

// Index only saved routes. The normal controller pass supplies all block observations.
// No second world scan, chunk loading, timer or remote lamp writes.
export function createWaves(boxes){
 const plans=new Map(),members=new Map(),clocks=new Map(),issues=new Map();
 let targets=new Map();
 const claims=(member,id)=>{const owners=members.get(member);return !!owners&&(owners.size>1||!owners.has(id));};
 function index(id,w){
  const prev=plans.get(id);
  if(!prev&&!w)return;
  if(prev){
   for(const n of prev.nodes){
    const set=members.get(n.id);
    set.delete(id);if(!set.size)members.delete(n.id);
    targets.delete(n.id);
   }
   plans.delete(id);
  }
  issues.delete(id);
  if(!w)return;
  if(!validRoster(id,w)){issues.set(id,'waveInvalid');return;}
  plans.set(id,w);
  for(const n of w.nodes){
   if(!members.has(n.id))members.set(n.id,new Set());
   members.get(n.id).add(id);
  }
 }
 function remove(id){
  const affected=[...(members.get(id)??[])].filter(k=>k!==id);
  clocks.delete(id);targets.delete(id);index(id);
  return affected;
 }
 function sync(lookup){
  if(!plans.size)return;
  const next=new Map();
  for(const [id,w] of plans){
   const result=validateWave(id,w,boxes,lookup,claims);
   if(typeof result==='string'){issues.set(id,result);continue;}
   issues.delete(id);
   for(const [k,target] of result)next.set(k,target);
  }
  targets=next;
 }
 // Rephase only after a complete cycle including the last yellow and all-red.
 // A non-negative one-off red extension aligns the next first phase. On loss
 // of coordination, cancel any pending extension and free-run locally from
 // the last safe boundary. Neither start nor the stored phases are rewritten.
 function apply(id,timed,tick){
  const goal=targets.get(id);
  let state=clocks.get(id);
  if(!goal&&!state)return;
  if(!timed.running||timed.powerOff||timed.flashYellow){clocks.delete(id);return;}
  const cycle=20*timed.phases.reduce((n,p)=>n+seconds(p),0);
  if(!cycle||goal&&goal.cycle!==cycle){clocks.delete(id);return;}
  if(state&&(state.base!==timed.start||state.cycle!==cycle)){clocks.delete(id);state=undefined;}
  const enabled=goal&&goal.base===timed.start&&goal.cycle===cycle;
  if(!state){
   if(!enabled)return;
   state={base:timed.start,origin:timed.start,cycle};
   clocks.set(id,state);
  }
  if(state.pending){
   const {end,resume}=state.pending;
   if(tick>=resume){state.origin=resume;delete state.pending;}
   else if(!enabled||mod(goal.epoch-resume,cycle)!==0){
    if(tick>=end)state.origin=tick;
    delete state.pending;
   }
  }
  if(enabled&&!state.pending){
   const wait=mod(goal.epoch-state.origin,cycle);
   if(wait){
    const end=tick<state.origin?state.origin:state.origin+(Math.floor((tick-state.origin)/cycle)+1)*cycle;
    state.pending={end,resume:end+wait};
   }
  }
  timed.start=state.origin;
  if(state.pending){
   const {end,resume}=state.pending;
   if(tick>=end){timed.start=resume;timed.waveWait=resume-tick;timed.waveHold=true;}
   else timed.waveWait=resume-end;
  }
  if(!enabled&&state.origin===state.base)clocks.delete(id);
 }
 return {index,remove,sync,apply,claims,issue:id=>issues.get(id),has:id=>members.has(id)};
}
