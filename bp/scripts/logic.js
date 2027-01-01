export const RAIL_CROSSING='ct:rail_crossing', TRAM_SIGNAL='ct:tram_signal';
export const isRailSignal=type=>type===RAIL_CROSSING||type===TRAM_SIGNAL;
export const TRAM_MOVEMENTS=['stop','straight','left','right'];
export const tramMode=l=>TRAM_MOVEMENTS.includes(l?.tramMode)?l.tramMode:'stop';
export function railAspect(l,tick,hold){
 if(l.type===RAIL_CROSSING)return l.railActive&&Number.isFinite(tick)?(Math.floor(tick/10)%2?'flash_right':'flash_left'):'dark';
 if(hold||!Number.isFinite(tick))return 'stop';
 const dt=tick-l.tramChangeTick;
 if(Number.isFinite(dt)&&dt>=0&&dt<60)return 'transition';
 if(Number.isFinite(dt)&&dt>=60&&dt<100)return 'stop';
 return tramMode(l);
}

export const names={led_guide:'交通LED提示屏',warning_beacon:'\u9ec4\u95ea\u8b66\u793a\u706f',lane_indicator:'\u8f66\u9053\u4fe1\u53f7\u706f',motor:'机动车信号灯',motor_round:'机动车圆灯',motor_straight:'机动车直行灯',motor_left:'机动车左转灯',motor_right:'机动车右转灯',motor_uturn:'机动车掉头灯',motor_bus:'公交专用灯',bicycle:'非机动车灯',pedestrian:'人行灯',countdown_single:'单数码管倒计时牌',countdown:'独立读秒灯'};
export const WARNING_BEACON='ct:warning_beacon';
export const isWarningBeacon=type=>type===WARNING_BEACON;
export const beaconMode=l=>l?.beaconMode==='game'?'game':'standard';
const wrapTick=(tick,size)=>((tick%size)+size)%size;
// 20 TPS: continuous yellow 48/min, 250 ms on / 1000 ms dark.
// The STOP sequence is purely a game mode, never the standard default.
export function beaconAspect(l,tick){
 if(!l.beaconEnabled||!Number.isFinite(tick))return 'dark';
 const origin=Number.isFinite(l.beaconOrigin)&&l.beaconOrigin<=tick?l.beaconOrigin:0;
 const elapsed=tick-origin;
 if(beaconMode(l)==='standard')return wrapTick(elapsed,25)<5?'yellow':'dark';
 const step=wrapTick(elapsed,70);
 return step>=30?'stop':step%10<5?'yellow':'dark';
}
export const LANE_INDICATOR='ct:lane_indicator';
export const isLaneIndicator=type=>type===LANE_INDICATOR||type==='ct:lane_double';
export const laneMode=l=>l?.laneMode==='open'||l?.laneMode==='window'?l.laneMode:'closed';
export function laneClockMinute(tick){
 return Number.isFinite(tick)?Math.floor((((tick+6000)%24000+24000)%24000)*1440/24000):null;
}
export function parseLaneClock(value){
 const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value).trim());
 return m?Number(m[1])*60+Number(m[2]):null;
}
const validMinute=x=>Number.isInteger(x)&&x>=0&&x<1440;
export function laneIsOpen(l,tick){
 const mode=laneMode(l);if(mode!=='window')return mode==='open';
 const start=l.laneStart,end=l.laneEnd,minute=laneClockMinute(tick);
 if(!validMinute(start)||!validMinute(end)||start===end||minute===null)return false;
 return start<end?minute>=start&&minute<end:minute>=start||minute<end;
}
export function removeLanePhaseMembers(c){
 let changed=false;
 c.phases=c.phases.filter(p=>{
  const lamps=p.lamps.filter(k=>!isLaneIndicator(c.lamps[k]?.type)&&!isRailSignal(c.lamps[k]?.type));
  if(lamps.length===p.lamps.length)return true;
  changed=true;p.lamps=lamps;
  return lamps.length>0;
 });
 return changed;
}
export const MAX_LAMPS=40, MAX_PHASES=20, MAX_RANGE=128;
export const signalKind=(type)=>typeof type==='string'?type.replace(/^ct:mounted_/,'ct:').replace(/_horizontal$/,''):type;
export const isLamp=(type)=>{
 if(typeof type!=='string'||!type.startsWith('ct:'))return false;
 if(isLaneIndicator(type)||isWarningBeacon(type)||isRailSignal(type)||/^ct:mounted_(motor|bicycle|pedestrian|motor_bus)$/.test(type))return true;
 const base=signalKind(type);
 return Object.hasOwn(names,base.slice(3))&&(base===type||(base!=='ct:pedestrian'&&!isTimer(base)));
};
export const TIMER='ct:countdown';
export const SINGLE_TIMER='ct:countdown_single';
export const LED_GUIDE='ct:led_guide';
export const isLedGuide=type=>type===LED_GUIDE;
export const isTimer=type=>type===TIMER||type===SINGLE_TIMER||isLedGuide(type);
export const isBus=(type)=>signalKind(type)==='ct:motor_bus';
export const DIRECTIONS=['round','straight','left','right','uturn'];
export const isMotorSignal=(type)=>typeof type==='string'&&(/^ct:motor(?:_(?:round|straight|left|right|uturn))?$/.test(signalKind(type)));
export const universalMotorType=(type)=>type==='ct:mounted_motor'?type:isMotorSignal(type)?(type.endsWith('_horizontal')?'ct:motor_horizontal':'ct:motor'):undefined;
export const getSignalDirection=(l)=>{
 if(!isMotorSignal(l?.type))return undefined;
 if(DIRECTIONS.includes(l.direction))return l.direction;
 const k=signalKind(l.type).slice('ct:motor_'.length);
 return DIRECTIONS.includes(k)?k:'round';
};
export const BUS_TYPES={round:'ct:motor_round',straight:'ct:motor_straight',left:'ct:motor_left'};
const resolvedBusSources=(c,l)=>['left','right','uturn','straight','round'].filter(k=>getSignalDirection(c.lamps[l.busFollow?.[k]])===k);
export const busSources=(c,l)=>resolvedBusSources(c,automaticGroupBus(c,l));
function busDisplay(c,f,id,l){
 const priority=!!f.phase?.busLead;
 l=automaticGroupBus(c,l);
 const sources=resolvedBusSources(c,l);
 const manual=l.busArrow??'round';
 const right=sources.includes('right')||(!sources.length&&manual==='right');
 const uturn=sources.includes('uturn')||(!sources.length&&manual==='uturn');
 const suffix=right?(uturn?'_ru':'_r'):(uturn?'_u':'');
 if(priority&&f.phase.lamps.includes(id))return {aspect:lampAspect(f,id,l.type),number:null,glyph:'priority_round'+suffix};
 if(!sources.length)return {aspect:lampAspect(f,id,l.type),number:null,glyph:manual+suffix};
 let glyph=sources.find(k=>f.phase?.lamps.includes(l.busFollow[k]));
 if(!glyph&&f.phase){
  const i=c.phases.indexOf(f.phase);
  for(let step=1;step<=c.phases.length&&!glyph;step++){
   const phase=c.phases[(i+step)%c.phases.length];
   glyph=sources.find(k=>phase.lamps.includes(l.busFollow[k]));
  }
 }
 glyph??=sources[0];
 const aspect=priority?lampAspect(f,id,l.type):lampAspect(f,l.busFollow[glyph],c.lamps[l.busFollow[glyph]].type);
 return {aspect,number:null,glyph:(aspect==='yellow'&&sources.length===1&&sources[0]==='round'?'priority_round':glyph)+suffix};
}
export const isSignal=(type)=>isLamp(type)&&!isTimer(type)&&!isWarningBeacon(type)&&!isRailSignal(type);
export const canShowCountdown=(type)=>isSignal(type)&&!isLaneIndicator(type)&&signalKind(type)!=='ct:motor_bus';
// Legacy dedicated displays were always on. Store false only when explicitly muted.
export const hasRemovableCounter=(type)=>isMotorSignal(type)||signalKind(type)==='ct:bicycle';
export const countdownSwitchState=(l)=>isLedGuide(l.type)?null:isTimer(l.type)?l.countdown!==false:canShowCountdown(l.type)&&!(hasRemovableCounter(l.type)&&l.countdownRemoved===true)?Boolean(l.countdown):null;
export function updateCounterHardware(l,removed){
 if(!hasRemovableCounter(l.type))return false;
 if(removed){l.countdownRemoved=true;l.countdown=false;}
 else {if(l.countdownRemoved)l.countdown=false;l.countdownRemoved=false;}
 return true;
}
export const coord=({x,y,z})=>x+','+y+','+z;
export const key=(d,p)=>d+'|'+coord(p);
export const emptyPhase=(n)=>({name:'',green:20,yellow:3,red:30,lamps:[]});
export const fresh=(d,p,owner)=>({d,p,owner,rev:0,lamps:{},phases:[emptyPhase(1)],running:false,start:0});
export function frame(c,t){
 if(c.waveHold){
  const phase=c.phases[c.phases.length-1];
  return {segment:'red',phase,elapsed:phase.red*20,waveWait:c.waveWait};
 }
 if(c.powerOff||!c.running||!c.phases.length||t<c.start)return {segment:'red',phase:null,elapsed:0};
 const length=c.phases.reduce((sum,p)=>sum+p.green+p.yellow+p.red,0)*20;
 let elapsed=(t-c.start)%length;
 for(const p of c.phases){
  if(elapsed<p.green*20)return {segment:'green',phase:p,elapsed};
  elapsed-=p.green*20;
  if(elapsed<p.yellow*20)return {segment:'yellow',phase:p,elapsed};
  elapsed-=p.yellow*20;
  if(elapsed<p.red*20)return {segment:'red',phase:p,elapsed};
  elapsed-=p.red*20;
 }
 return {segment:'red',phase:null,elapsed:0};
}
const PEDESTRIAN_FLASH_TICKS=10*20;
export const MOTOR_GREEN_FLASH_TICKS=3*20;
// The three-second motor clearance has equal 10-tick dark/light halves.
export const motorGreenFlashOff=left=>left<=MOTOR_GREEN_FLASH_TICKS&&(MOTOR_GREEN_FLASH_TICKS-left)%20<10;
export function lampAspect(f,id,type){
 if(isLaneIndicator(type))return 'red';
 if(!f.phase?.lamps.includes(id)||f.segment==='red')return 'red';
 if(signalKind(type)==='ct:pedestrian'){
  // Clearance lasts through the shared phase's amber. Flash from the
  // pedestrian's own last ten seconds, not the motor green boundary.
  const left=(f.phase.yellow+(f.segment==='green'?f.phase.green:0))*20-f.elapsed;
  return left<=PEDESTRIAN_FLASH_TICKS&&(PEDESTRIAN_FLASH_TICKS-left)%20<10?'green_flash_off':'green';
 }
 if(f.segment==='green'){
  const left=f.phase.green*20-f.elapsed;
  return motorGreenFlashOff(left)?'green_flash_off':'green';
 }
 return 'yellow';
}
export function within(a,b){return Math.max(...['x','y','z'].map(k=>Math.abs(a[k]-b[k])))<=MAX_RANGE;}
export function duration(value,min,max){
 const s=String(value).trim();if(!/^\d{1,3}$/.test(s))return null;
 const n=Number(s);return n>=min&&n<=max?n:null;
}
export function detach(c,id,pruneEmpty=false){
 const group=c.lamps[id]?.group;
 delete c.lamps[id];
 if(c.busPriority&&!Object.values(c.lamps).some(l=>isBus(l.type)))c.busPriority=false;
 if(group&&c.groups&&!Object.values(c.lamps).some(l=>l.group===group))delete c.groups[group];
 c.phases=c.phases.filter(p=>{
  if(!p.lamps.includes(id))return true;
  p.lamps=p.lamps.filter(x=>x!==id);
  return !pruneEmpty||p.lamps.length>0;
 });
 for(const l of Object.values(c.lamps)){if(l.target===id)delete l.target;if(l.targetNext===id)delete l.targetNext;if(l.busFollow)for(const k of Object.keys(l.busFollow))if(l.busFollow[k]===id)delete l.busFollow[k];}
}
export const label=(l)=>names[l.type.slice(3)]+' · '+coord(l.p);

export function remaining(c,f,id){
 if(!f.phase||!id||!c.lamps[id]||!isSignal(c.lamps[id].type)||isLaneIndicator(c.lamps[id].type))return null;
 const p=f.phase,current=p.lamps.includes(id);
 let color='red',ticks;
 const pedestrian=signalKind(c.lamps[id].type)==='ct:pedestrian';
 if(current&&f.segment==='green'){color='green';ticks=(p.green+(pedestrian?p.yellow:0))*20-f.elapsed;}
 else if(current&&f.segment==='yellow'){color=pedestrian?'green':'yellow';ticks=p.yellow*20-f.elapsed;}
 else {
  ticks=({green:p.green+p.yellow+p.red,yellow:p.yellow+p.red,red:p.red}[f.segment])*20-f.elapsed;
  const i=c.phases.indexOf(p);
  let found=false;
  for(let n=1;n<=c.phases.length;n++){
   if(i+n===c.phases.length&&c.waveWait)ticks+=c.waveWait;
   const q=c.phases[(i+n)%c.phases.length];
   if(q.lamps.includes(id)){found=true;break;}
   ticks+=(q.green+q.yellow+q.red)*20;
  }
  if(!found)return null;
 }
 const seconds=Math.ceil(ticks/20);
 return seconds>=1&&seconds<=99?{color,seconds}:null;
}
// Only matching loaded installation directions and explicitly selected motor movement.
export function ledGuideCanFollow(guide,source){
 return !!guide?.mountFacing&&guide.mountFacing===source?.mountFacing&&['straight','right'].includes(getSignalDirection(source));
}
export function ledGuideTarget(c,guide){
 const id=guide?.target;
 return id&&ledGuideCanFollow(guide,c.lamps[id])?id:undefined;
}
export function ledGuideOutput(c,f,guide){
 const id=ledGuideTarget(c,guide);
 if(c.powerOff||!id)return {aspect:'dark',number:null};
 const source=c.lamps[id],glyph=getSignalDirection(source);
 const raw=lampAspect(f,id,source.type);
 return {aspect:raw==='green_flash_off'?'dark':raw,number:null,glyph};
}
export function ledGuideVisual(c,f,id,value){
 if(value.aspect!=='green'||getSignalDirection(c.lamps[id])!=='right')return value;
 const takeover=Object.values(c.lamps).some(l=>isLedGuide(l.type)&&ledGuideTarget(c,l)===id&&ledGuideOutput(c,f,l).aspect==='green');
 return takeover?{...value,aspect:'dark'}:value;
}
export function display(c,f,id,l){
 if(c.powerOff){if(isBus(l.type)){const d=busDisplay(c,{phase:null,segment:'red'},id,l);return {...d,aspect:'dark'};}return {aspect:'dark',number:null,glyph:'round'};}
 if(isRailSignal(l.type))return {aspect:railAspect(l,c.beaconTick,c.beaconHold),number:null};
 if(isWarningBeacon(l.type))return {aspect:c.beaconHold?'dark':beaconAspect(l,c.beaconTick),number:null};
 if(isLaneIndicator(l.type)){
  const aspect=!c.laneHold&&laneIsOpen(l,c.laneWorldTick)?'green':'red';
  return {aspect,number:null};
 }
 if(isBus(l.type)){
  const shown=busDisplay(c,f,id,l);
  if(shown.aspect!=='red')return shown;
  const sources=busSources(c,l);
  const glyph=sources.length===1&&sources[0]!=='round'?sources[0]:'round';
  return {...shown,glyph:glyph+(shown.glyph.match(/_(r|u|ru)$/)?.[0]??'')};
 }
 if(isLedGuide(l.type))return ledGuideOutput(c,f,l);
 if(isTimer(l.type)){
  if(!countdownSwitchState(l))return {aspect:'dark',number:null};
  const ref=countdownTarget(c,f,l);
  const s=remaining(c,f,ref);
  if(l.type===SINGLE_TIMER&&s?.seconds>9)return {aspect:'dark',number:null};
  // Normal amber is a yellow numeric countdown. Only explicit warningDisplay
  // selects the yellow_flash_rows texture and does not emit a numeral.
  if(s&&(s.color==='green'||signalKind(c.lamps[ref]?.type)!=='ct:pedestrian'))return {aspect:s.color,number:s.seconds};
  return {aspect:'dark',number:null};
 }
 const aspect=lampAspect(f,id,l.type);
 const s=countdownSwitchState(l)===true&&aspect!=='yellow'&&!(signalKind(l.type)==='ct:pedestrian'&&aspect==='red')?remaining(c,f,id):null;
 const readable=s&&(s.color==='green'||(s.color==='red'&&signalKind(l.type)!=='ct:pedestrian'));
 return {aspect,number:readable?s.seconds:null};
}

export function countdownTarget(c,f,l){
 const a=l.target;
 const old=l.targetNext, oldA=explicitGroup(c,a),oldB=explicitGroup(c,old);
 // Keep older deliberately saved ungrouped links, but do not follow across explicit groups.
 const b=old&&(sameLampGroup(c,a,old)||!oldA&&!oldB)?old:undefined;
 const g=b||isSignal(c.lamps[a]?.type)&&!isLaneIndicator(c.lamps[a]?.type)?undefined:groupTimerTarget(c,f,l);
 if(g)return g;
 if(!isSignal(c.lamps[a]?.type))return isSignal(c.lamps[b]?.type)?b:undefined;
 if(!isSignal(c.lamps[b]?.type)||a===b||!f.phase)return a;
 const starting=c.phases.indexOf(f.phase);
 if(f.segment!=='red'){
  if(f.phase.lamps.includes(a))return a;
  if(f.phase.lamps.includes(b))return b;
 }
 for(let n=0;n<c.phases.length;n++){
  const prev=c.phases[(starting-n+c.phases.length)%c.phases.length];
  if(prev.lamps.includes(a))return b;
  if(prev.lamps.includes(b))return a;
 }
 return a;
}


export const isPolePart = id => ['ct:pole','ct:pole_slope_foot'].includes(id);
export function poleProfile(up,down,grounded,attached,id){
 if(up||down||grounded)return up?(down?'shaft':'base'):(down?'top':'base_top');
 return attached?'arm':'base_top';
}

export function groupRows(c){
 const rows=new Map();
 for(const [id,l] of Object.entries(c.lamps)){
  const group=l.group??id;
  if(!rows.has(group))rows.set(group,[]);
  rows.get(group).push([id,l]);
 }
 return [...rows];
}
export function ensureGroup(c,id){
 const l=c.lamps[id];if(!l)return undefined;
 if(!l.group){
  do{c.groupSerial=(c.groupSerial??0)+1;l.group='g'+c.groupSerial;}
  while(Object.hasOwn(c.groups??{},l.group)||Object.values(c.lamps).some(s=>s!==l&&s.group===l.group));
 }
 c.groups??={};c.groups[l.group]??={auto:true};
 return l.group;
}
export function joinSignalGroup(c,anchor,additions){
 const a=c.lamps[anchor],g=ensureGroup(c,anchor);
 if(!g)return;
 for(const [id,data] of additions){
  if(c.lamps[id])continue;
  const l={...data,group:g};
  if(canShowCountdown(l.type))l.countdown=countdownSwitchState(l)!==null&&countdownSwitchState(a)===true;
  if(isTimer(l.type)&&isSignal(a.type)&&(!isLedGuide(l.type)||ledGuideCanFollow(l,a)))l.target=anchor;
  const kind=signalKind(l.type), ak=signalKind(a.type);
  const motor=isMotorSignal(l.type)&&isMotorSignal(a.type);
  if(motor&&universalMotorType(l.type)===l.type&&getSignalDirection(l)==='round')l.direction=getSignalDirection(a);
  const repeat=motor?getSignalDirection(l)===getSignalDirection(a):
    kind===ak&&(kind==='ct:pedestrian'||kind==='ct:bicycle');
  if(repeat){
   l.inheritedPhase=true;
   for(const p of c.phases)if(p.lamps.includes(anchor)&&!p.lamps.includes(id))p.lamps.push(id);
  }
  c.lamps[id]=l;
 }
}
function automaticGroupBus(c,l){
 const auto=l.group&&c.groups?.[l.group]?.auto!==false;
 if(!auto||Object.values(l.busFollow??{}).some(Boolean))return l;
 if(c.lookup){
  if(!c.lookup.bus){
   const groups=c.lookup.bus=new Map();
   for(const [id,s] of Object.entries(c.lamps)){
    const dir=getSignalDirection(s);
    if(!dir||!s.group||!s.mountFacing)continue;
    const faces=groups.get(s.group)??new Map();
    const follow=faces.get(s.mountFacing)??{};
    follow[dir]??=id;
    faces.set(s.mountFacing,follow);groups.set(s.group,faces);
   }
  }
  const follow=c.lookup.bus.get(l.group)?.get(l.mountFacing);
  return follow?{...l,busFollow:follow}:l;
 }
 const follow={};
 for(const [id,s] of Object.entries(c.lamps)){
  const d=s.group===l.group&&(l.mountFacing&&s.mountFacing&&l.mountFacing===s.mountFacing)&&getSignalDirection(s);
  if(d&&['round','straight','left','right','uturn'].includes(d))follow[d]??=id;
 }
 return Object.keys(follow).length?{...l,busFollow:follow}:l;
}
// A refresh has one frame, so identical automatic boards share a target.
function groupTimerTarget(c,f,l){
 if(!c.lookup)return findGroupTimerTarget(c,f,l);
 const cache=c.lookup.timers??=new Map();
 const group=cache.get(l.group)??new Map();
 if(!group.has(l.mountFacing))group.set(l.mountFacing,findGroupTimerTarget(c,f,l));
 cache.set(l.group,group);
 return group.get(l.mountFacing);
}
function findGroupTimerTarget(c,f,l){
 if(!f.phase)return undefined;
 if(l.group&&c.groups?.[l.group]?.auto===false)return undefined;
 const scheduled=c.lookup?.scheduled??new Set(c.phases.flatMap(p=>p.lamps));
 if(c.lookup)c.lookup.scheduled=scheduled;
 const eligible=Object.entries(c.lamps).filter(([id,s])=>scheduled.has(id)&&isSignal(s.type)&&!isLaneIndicator(s.type)&&(!l.mountFacing||!s.mountFacing||l.mountFacing===s.mountFacing));
 if(!l.group)return eligible.length===1?eligible[0][0]:undefined;
 const sameGroup=eligible.filter(([,s])=>s.group===l.group);
 // A lone lamp already defines the countdown; do not require a turn or borrow another group.
 if(sameGroup.length===1)return sameGroup[0][0];
 const local=sameGroup.filter(([,s])=>isMotorSignal(s.type));
 // An automatic counter may follow consecutive movements in other lamp groups
 // only when its own group anchors it to the same real face. Explicit targets stay separate.
 const members=l.mountFacing&&local.length?Object.entries(c.lamps).filter(([,s])=>isMotorSignal(s.type)&&s.mountFacing===l.mountFacing&&c.groups?.[s.group]?.auto!==false):local;
 const straight=members.find(([,s])=>getSignalDirection(s)==='straight')??members.find(([,s])=>getSignalDirection(s)==='round');
 const turns=members.filter(([,s])=>['left','right','uturn'].includes(getSignalDirection(s)));
 if(!straight||!turns.length)return undefined;
 const valid=new Set([straight[0],...turns.map(([id])=>id)]);
 const inPhase=p=>p.lamps.filter(id=>valid.has(id));
 const active=inPhase(f.phase),from=c.phases.indexOf(f.phase);
 if(f.segment!=='red'&&active.length)return active.includes(straight[0])?straight[0]:active[0];
 if(from>=0)for(let offset=1;offset<=c.phases.length;offset++){
  const next=inPhase(c.phases[(from+offset)%c.phases.length]);
  if(next.length)return next.includes(straight[0])?straight[0]:next[0];
 }
 return straight[0];
}

export function signalTimingIndices(c,k,l){
 const ids=new Set([k]);
 if(isTimer(l.type)){if(l.target)ids.add(l.target);if(l.targetNext)ids.add(l.targetNext);}
 if(isBus(l.type)){const source=automaticGroupBus(c,l);for(const d of resolvedBusSources(c,source))ids.add(source.busFollow[d]);}
 return c.phases.map((p,i)=>p.lamps.some(k=>ids.has(k))?i:-1).filter(i=>i>=0);
}

export const isTurn=l=>['left','right','uturn'].includes(getSignalDirection(l));

export const explicitGroup=(c,key)=>{
 const g=c.lamps[key]?.group;
 return typeof g==='string'&&g.trim()?g:undefined;
};
export const sameLampGroup=(c,a,b)=>{
 const g=explicitGroup(c,a);
 return g!==undefined&&g===explicitGroup(c,b);
};
export function groupedMotorLamps(c,entries=Object.entries(c.lamps)){
 const groups=new Map();
 for(const [k,l] of entries){
  const g=explicitGroup(c,k);
  if(!g||!isMotorSignal(l.type))continue;
  if(!groups.has(g))groups.set(g,[]);
  groups.get(g).push([k,l]);
 }
 return [...groups];
}
export function insertGroupSequence(c,phases,order,after,group){
 if(!group||!order.length||order.some(p=>!p.lamps.length||p.lamps.some(k=>explicitGroup(c,k)!==group)))return undefined;
 if(after!==undefined&&!phases[after]?.lamps.some(k=>explicitGroup(c,k)===group))return undefined;
 return insertSequence(phases,order,after);
}

// Successor candidates come from the stored group, never just from the bearing.
export function followingTurns(c,faces,previous){
 const used=new Set(previous?.lamps??[]);
 const eligible=new Set([...used].map(k=>explicitGroup(c,k)).filter(Boolean));
 return Object.entries(c.lamps).filter(([k,l])=>!used.has(k)&&eligible.has(explicitGroup(c,k))&&isTurn(l)&&[...used].some(a=>sameLampGroup(c,a,k)&&(!faces[a]||faces[a]===faces[k])))
  .sort(([a,l],[b,r])=>DIRECTIONS.indexOf(getSignalDirection(l))-DIRECTIONS.indexOf(getSignalDirection(r)));
}

// Move selected lights, not entire rounds. Anchor at the first light chosen
// (or directly after the selected round), keeping unrelated timings intact.
export function insertSequence(phases,order,after){
 const moved=new Set(order.flatMap(p=>p.lamps)),result=[];
 const anchor=after===undefined?phases.findIndex(p=>p.lamps.includes(order[0].lamps[0])):after+1;
 let index;
 for(const [i,p] of phases.entries()){
  if(i===anchor)index=result.length;
  const lamps=p.lamps.filter(k=>!moved.has(k));
  if(lamps.length||!p.lamps.length&&(phases.length!==1||p.name))result.push({...p,lamps});
 }
 index??=result.length;
 result.splice(index,0,...order);
 return {phases:result,index:index+order.length-1};
}

// Native lamp face, explicit assembly group and displayed movement are distinct.
export function approachRows(c,facings){
 const sides=['north','east','south','west'];
 return Object.entries(c.lamps).map(([id,l])=>{
  const group=explicitGroup(c,id),face=sides.includes(facings[id])?facings[id]:null,type=signalKind(l.type);
  const glyph=getSignalDirection(l);
  const movement=glyph==='round'?'straight':glyph??(type==='ct:bicycle'?l.bicycleDirection??'straight':null);
  return {id,group,face,type,glyph,movement,scope:face&&group?JSON.stringify([group,face]):null};
 });
}
const sequenceMovement=['straight','left','right','uturn'];
const opposingAxes=[['north','south'],['east','west']];
export function automaticApproachRows(c,rows){
 const byFace=new Map();
 for(const r of rows){
  if(!r.face||!r.glyph||!sequenceMovement.includes(r.movement)||!r.group)continue;
  if(!byFace.has(r.face))byFace.set(r.face,new Set());
  byFace.get(r.face).add(r.group);
 }
 return rows.map(r=>{
  if(!r.face||r.scope||(!r.glyph&&!['ct:pedestrian','ct:bicycle'].includes(r.type)))return r;
  const groups=byFace.get(r.face);
  if(!groups?.size)return {...r,scope:JSON.stringify([null,r.face,'auto-approach']),inferred:true};
  if(groups.size!==1)return r;
  const [group]=groups;
  if(c.groups?.[group]?.auto===false)return r;
  return {...r,scope:JSON.stringify([group,r.face]),inferred:true};
 });
}
export function suggestPlan(c,facings){
 // A full rebuild. Running phases are not inputs: only the bound lights,
 // per-group automation preference, live bearing, and displayed movement.
 const rows=automaticApproachRows(c,approachRows(c,facings)), phases=[],pending=[],notes=[];
 const links=new Map(),made=new Map(),isolated=new Map();
 const bucket=r=>r.scope??'ungrouped:'+r.id;
 const enabled=r=>r.scope&&c.groups?.[r.group]?.auto!==false;
 const code=(kind,r)=>notes.push({kind,id:r.id,group:r.group,face:r.face,movement:r.movement});
 const add=(members,green)=>{
  if(phases.length>=MAX_PHASES){for(const r of members){pending.push(r.id);code('limit',r);}return null;}
  const phase={...emptyPhase(),green,red:2,lamps:members.map(r=>r.id)};
  phases.push(phase);
  return phase;
 };
 for(const r of rows){
  if(!r.glyph||!r.face)continue;
  const k=bucket(r);
  if(!links.has(k))links.set(k,{face:r.face,movements:new Map()});
  const m=links.get(k).movements;
  if(!m.has(r.movement))m.set(r.movement,[]);
  m.get(r.movement).push(r);
 }
 // Merge verified opposite straight lights for one green. Only the stage is
 // shared; each lamp retains its own group for its turn and accessory lookup.
 const pairedEligible=([,members])=>members.every(r=>!r.group||c.groups?.[r.group]?.auto!==false);
 const entries=(face,movement)=>[...links].filter(([,v])=>v.face===face&&v.movements.has(movement))
  .map(([k,v])=>[k,v.movements.get(movement)]);
 const pair=(bundles,movement)=>{
  if(!bundles.length)return null;
  const p=add(bundles.flatMap(([,members])=>members),movement==='straight'?20:10);
  if(p)for(const [k] of bundles)made.set(JSON.stringify([k,movement]),p);
  return p;
 };
 for(const axis of opposingAxes){
  const straight=axis.map(face=>entries(face,'straight'));
  // Share only the same indicated movement across opposite eligible approaches.
  // Group identities stay separate for accessory lookups and manual editing.
  const merged=new Map();
  for(const movement of sequenceMovement){
   const matching=axis.map(face=>entries(face,movement).filter(pairedEligible));
   if(matching.every(bundles=>movement==='straight'?bundles.length>0:bundles.length===1))merged.set(movement,matching.flat());
  }
  const order=!merged.has('straight')&&!straight[0].length&&straight[1].length?[1,0]:[0,1];
  const emitted=new Set();
  for(const i of order)for(const movement of sequenceMovement){
   const shared=merged.get(movement)??[];
   if(shared.length&&!emitted.has(movement)){
    emitted.add(movement);
    if(pair(shared,movement))notes.push({kind:movement==='straight'?'opposingStraight':'opposingTurn',axis:[...axis],movement});
   }
   const included=new Set(shared.map(([k])=>k));
   for(const bundle of entries(axis[i],movement))if(!included.has(bundle[0]))pair([bundle],movement);
  }
 }
 for(const r of rows){
  if(isTimer(r.type)||pending.includes(r.id))continue;
  if(isLaneIndicator(r.type)||isWarningBeacon(r.type)||isRailSignal(r.type))continue;
  if(!r.face){pending.push(r.id);code('orientation',r);continue;}
  if(r.glyph)continue;
  const straight=made.get(JSON.stringify([bucket(r),'straight']));
  if(r.type==='ct:motor_bus'){
   const source=Object.values(c.lamps[r.id].busFollow??{}).some(id=>phases.some(p=>p.lamps.includes(id)))||enabled(r)&&straight;
   if(source)code('busFollow',r);
   else{pending.push(r.id);code('busOff',r);}
   continue;
  }
  if(r.type==='ct:bicycle'||r.type==='ct:pedestrian'){
   const pedestrian=r.type==='ct:pedestrian';
   const match=pedestrian?straight:made.get(JSON.stringify([bucket(r),r.movement]));
   // A crossing's head must agree with the actual physical face and explicit
   // group of the straight signals. Never attach it to a turning stage.
   if(enabled(r)&&match){match.lamps.push(r.id);code(pedestrian?'pedPaired':'bikePaired',r);continue;}
   const k=JSON.stringify([r.type,bucket(r),r.movement]);
   if(!isolated.has(k))isolated.set(k,[]);
   isolated.get(k).push(r);
  }
 }
 for(const family of isolated.values()){
  if(add(family,family[0].type==='ct:pedestrian'?15:10))
   for(const r of family)code('isolated',r);
 }
 return {phases,pending,notes,rows};
}
// Detect turns only on the same physical face. Existing mixed or repeated
// movements require manual review; never split or reorder those silently.
export function detectedTurns(c,faces,changed){
 const rows=Object.entries(c.lamps).filter(([k,l])=>isMotorSignal(l.type)&&faces[k]);
 const byFace=new Map();
 for(const [k,l] of rows){
  const side=faces[k],group=explicitGroup(c,k),arrow=getSignalDirection(l);
  if(!group)continue;
  const scope=JSON.stringify([group,side]);
  if(!byFace.has(scope))byFace.set(scope,new Map());
  const groups=byFace.get(scope);
  if(!groups.has(arrow))groups.set(arrow,[]);
  groups.get(arrow).push(k);
 }
 const matches=[];
 for(const [scope,groups] of byFace){
  const [group,side]=JSON.parse(scope);
  const main=groups.get('straight')??groups.get('round');
  const turns=['left','right','uturn'].map(d=>groups.get(d)).filter(Boolean);
  if(!main||!turns.length||!main.concat(...turns).some(k=>changed.has(k)))continue;
  if(main.concat(...turns).some(k=>c.phases.filter(p=>p.lamps.includes(k)).length>1))continue;
  matches.push({group,side,main,turns});
 }
 return matches;
}

// A runtime-only prefix leaves the saved cycle and explicit bus followers intact.
export function poweredSchedule(c,on){
 const entries=Object.entries(c.lamps);
 const disabled=entries.filter(([k,l])=>!on(k,l));
 if(!disabled.length)return c;
 const lamps=Object.fromEntries(entries.filter(([k,l])=>on(k,l)));
 const phases=c.phases.map(p=>({...p,lamps:p.lamps.filter(k=>Object.hasOwn(lamps,k))})).filter(p=>p.lamps.length);
 return {...c,lamps,phases};
}
export function withBusPriority(c){
 if(!c.busPriority)return c;
 const lead=Object.entries(c.lamps).filter(([,l])=>isBus(l.type)).map(([k])=>({
  ...emptyPhase(),busLead:true,green:c.busSeconds??5,red:2,lamps:[k]
 }));
 return lead.length?{...c,phases:[...lead,...c.phases]}:c;
}

export function warningDisplay(l,tick){
 if(isTimer(l.type))return {aspect:tick%20>=10?'dark':'yellow_flash_rows',number:null};
 if(isLaneIndicator(l.type))return {aspect:'red',number:null};
 const off=isTimer(l.type)||signalKind(l.type)==='ct:pedestrian'||tick%20>=10;
 return {aspect:off?'dark':'yellow',number:null,glyph:'round'};
}
