import {portableUI,isPortable} from './portable-ui.js';
import {phasePlan,phaseFrame,phaseDisplay,invalidatePhasePlan} from './phase-work.js';
import {DUAL,normalizeDual,saveDual,confirmDual,resetDual,outputDual,paintDual} from './dual-lane.js';
import {frameKind,lampType,frameItems,frameColors,frameColor,acceptsFrame,changeFrame,framed} from './signal-frames.js';
import {SPEAKER_ITEM,acceptsSpeaker,createPedestrianSpeaker} from './pedestrian-speaker.js';
import {readShape,updateShape,shape,setBus,busSymbol,busFields} from './shapes.js';
import {registerMonitorMount} from './monitor-mount.js';
import "./xiyicity-manual/manual.js";
import {monitoringDevices,monitorState,SMALL,MEDIUM,LARGE,MAX_JUNCTIONS,cabinetDeviceKind,canBind,createWaves,period,waveSchedule,validRoster,validateWave} from './cabinet-logic.js';

import { world, system, ItemStack, BlockTypes, BlockPermutation, BlockVolume, CommandPermissionLevel, PlayerPermissionLevel, CustomCommandParamType, CustomCommandStatus, CustomCommandSource } from '@minecraft/server';
import {tickBoundFlames,flameCandidateChanged} from './bound-flames.js';
import {installFlameCleanup,removeFlameViewer,removeFlameAt} from './bound-flame-emitters.js';
installFlameCleanup(world,system);
import { createTrafficAccess, registerTrafficCommand } from './traffic-access.js';
import { CustomForm, ObservableString, ObservableNumber, ObservableBoolean, ObservableUIRawMessage, DataDrivenScreenClosedReason } from '@minecraft/server-ui';
import { isRailSignal, RAIL_CROSSING, TRAM_SIGNAL, TRAM_MOVEMENTS, tramMode, isLamp, isSignal, signalKind, isBus, isMotorSignal, universalMotorType, getSignalDirection, isLaneIndicator, isWarningBeacon, beaconMode, laneMode, laneIsOpen, parseLaneClock, removeLanePhaseMembers, DIRECTIONS, busSources, canShowCountdown, countdownSwitchState, isLedGuide, ledGuideTarget, hasRemovableCounter, updateCounterHardware, isTimer, display, MAX_LAMPS, MAX_PHASES, fresh, frame, coord, within, duration, detach, key, emptyPhase, warningDisplay, isTurn, insertGroupSequence, followingTurns, explicitGroup, sameLampGroup, groupedMotorLamps, ensureGroup, withBusPriority, poweredSchedule, suggestPlan, signalTimingIndices } from './logic.js';
import { recognizeAddition } from './junction-recognition.js';
import { groupedPreviewRows, rehearsalSteps, groupedPreviewText, sampleJunctionView } from './junction-preview.js';
import { createCabinetDoor } from './cabinet-door.js';
import { CLOSE_MOUNT,createCloseMount,isMountedSignal } from './close-mount.js';
import {poleComponent,poleNeighbourChange} from './pole-links.js';
import {fitArmLamp,armLampComponent} from './arm-fit.js';
import {ordinaryDeadline,canSkipOrdinary} from './refresh-deadline.js';
import {COUNTDOWN_FITTED,createDigitDisplay} from './digit-display-runtime.js';
import {digitPose} from './digit-display-poses.js';
const digits=createDigitDisplay(world,system,digitPose);
import {installOptics,paintOptic,readOptic,opticalView,hasOptic,clearOptic,registerPointProxy,leadOpticPoints} from './optic-runtime.js';
installOptics(world,system,BlockPermutation);
import {fitCabinet,fitSmallCabinet,isCabinetType,refreshCabinetSupport,refreshCabinetOnSlope} from './slope-mount.js';
const resolveSlope=(id,states)=>BlockPermutation.resolve(id,states);
const cabinetDoor=createCabinetDoor({system,world,onSupport:refreshCabinetSupport});

const trafficForms=new Map(),trafficDoors=new Map();
const traffic=createTrafficAccess({world,isOperator:p=>{
 const rank=p.commandPermissionLevel;
 return typeof rank==='number'?rank>=CommandPermissionLevel.GameDirectors:p.playerPermissionLevel===PlayerPermissionLevel.Operator;
},onChange:sweepTrafficAccess});
system.beforeEvents.startup.subscribe(({blockComponentRegistry,itemComponentRegistry,customCommandRegistry})=>{
 registerPointProxy(blockComponentRegistry);
 itemComponentRegistry.registerCustomComponent('ct:traffic_wrench',{onUse:e=>queueTrafficPanel(e.source)});
 registerTrafficCommand(customCommandRegistry,{admin:CommandPermissionLevel.Admin,paramType:CustomCommandParamType,
  status:CustomCommandStatus,originEntity:CustomCommandSource.Entity,system,access:traffic,report:trafficResult,translate:tr});
 cabinetDoor.register(blockComponentRegistry);
 registerMonitorMount(blockComponentRegistry,system);
 blockComponentRegistry.registerCustomComponent('ct:arm_fit',armLampComponent());
 const closeChanged=e=>{
  try{
   if(e.getChanges&&!e.getChanges().some(c=>{
    const a=c.previousPermutation,b=c.blockPermutation;
    return a?.type?.id!==b?.type?.id||['ct:pole_profile','ct:pole_links','ct:arm_taper','ct:rod_group','ct:rod_index','minecraft:cardinal_direction','ct:mount_slot'].some(k=>a?.getState(k)!==b?.getState(k));
   }))return;
  }catch{} // conservative if API event data are incomplete.
  closeMount.touch(e.block.dimension.id,loc(e.block));
 };
 const closePlaced=({block})=>closeMount.touch(block.dimension.id,loc(block));
 blockComponentRegistry.registerCustomComponent('ct:close_mount_place',{beforeOnPlayerPlace:e=>closeMount.beforePlace(e),onPlace:closePlaced,onNeighborChanged:closeChanged});
 blockComponentRegistry.registerCustomComponent('ct:close_mount_watch',{onPlace:closePlaced,onNeighborChanged:closeChanged});
 blockComponentRegistry.registerCustomComponent('ct:mount_lamp',{beforeOnPlayerPlace:e=>{
  const face=String(e.face).toLowerCase();
  if(['north','east','south','west'].includes(face))
   e.permutationToPlace=e.permutationToPlace.withState('minecraft:cardinal_direction',face);
  e.permutationToPlace=fitArmLamp(e.block,fitSmallCabinet(e.block,fitCabinet(e.block,e.permutationToPlace)));
 }});
 blockComponentRegistry.registerCustomComponent('ct:automatic_pole',poleComponent(system,resolveSlope));
 blockComponentRegistry.registerCustomComponent('ct:lamp_idle',{onPlace:({block})=>{if(ready)tickLooseLamp(block);},onTick:({block})=>tickLooseLamp(block)});
});

const LINKER='ct:linker', STORE='ct:box/', VOID='ct:reset/';
const boxes=new Map(), bindings=new Map(), sessions=new Map(), resets=new Map(), ui=new Set(), doorSessions=new Map(), powerHold=new Map();
function endFlameSelection(id){
 if(sessions.delete(id))removeFlameViewer(id,new Map(world.getAllPlayers().map(p=>[p.id,p])));
}

const waves=createWaves(boxes);
const LAMP_OFF='ct:lamp_off/', BUS_IDLE_ARROW='ct:lamp_bus_arrow/';
const lampOff=new Map(), busIdleArrow=new Map();
let phasePowerEpoch=0;
const powerKind=type=>isMotorSignal(type)?'ct:motor':signalKind(type);
const hasPower=(k,type)=>lampOff.get(k)!==powerKind(type);
const setLocalLampEntry=(map,prefix,k,value)=>{
 if(map.get(k)===value)return;
 world.setDynamicProperty(prefix+k,value);
 if(value===undefined)map.delete(k);else map.set(k,value);
 if(map===lampOff)phasePowerEpoch++;
};
const activeCycle=c=>lampOff.size?poweredSchedule(c,(k,l)=>hasPower(k,l.type)):c;
const setLampPower=(k,type,on)=>setLocalLampEntry(lampOff,LAMP_OFF,k,on?undefined:powerKind(type));
function forgetLampPower(k){
 setLocalLampEntry(lampOff,LAMP_OFF,k,undefined);
 setLocalLampEntry(busIdleArrow,BUS_IDLE_ARROW,k,undefined);
}
let ready=false;
const pedestrianSpeaker=createPedestrianSpeaker({world,system,readBlock:(d,p)=>blockAt(d,p),key,lampType,isBound:id=>bindings.has(id)});
const closeMount=createCloseMount({world,BlockPermutation,readBlock:(d,p)=>blockAt(d,p),occupied:k=>bindings.has(k),notify:(p,m,...v)=>msg(p,tr(m,...v)),onRelocate:(d,p,q)=>{
 const from=key(d,p),to=key(d,q),id=bindings.get(from),c=boxes.get(id),l=c?.lamps[from];
 const moved=blockAt(d,q),type=lampType(moved);
 pedestrianSpeaker.relocate(d,p,q,moved);
 if(!hasPower(from,type))setLampPower(to,type,false);
 if(busIdleArrow.has(from))setLocalLampEntry(busIdleArrow,BUS_IDLE_ARROW,to,busIdleArrow.get(from));
 forgetLampPower(from);
 if(!l){if(isLamp(type))rest(moved);return;}
 bindings.delete(from);bindings.set(to,id);invalidateLamp(from);
 c.lamps[to]={...l,p:q};delete c.lamps[from];
 for(const phase of c.phases)phase.lamps=phase.lamps.map(k=>k===from?to:k);
 for(const lamp of Object.values(c.lamps)){
  for(const field of ['target','targetNext'])if(lamp[field]===from)lamp[field]=to;
  if(lamp.busFollow)for(const dir of Object.keys(lamp.busFollow))if(lamp.busFollow[dir]===from)lamp.busFollow[dir]=to;
 }
 c.rev++;save(id,c);
},onDemount:(d,p,from,to)=>{
 const k=key(d,p),id=bindings.get(k),c=boxes.get(id);
 if(c?.lamps[k]?.type===from){c.lamps[k].type=to;c.rev++;save(id,c);}
 else {const b=blockAt(d,p);if(b&&lampType(b)===to)rest(b);}
}});
// One authoritative lamp observation per refresh. Weak keys cannot keep removed cabinets alive.
const lampObservation=new WeakMap();
const observed=c=>{const o=lampObservation.get(c);return o?.rev===c.rev?o:undefined;};
const text=(value)=>typeof value==='object'?value:{text:String(value)};
const raw=(...parts)=>({rawtext:parts.map(text)});
const tr=(id,...parts)=>({translate:'ct.ui.'+id,...(parts.length?{with:raw(...parts)}:{})});
const msg=(p,s)=>{try{p.sendMessage(raw('§6[',tr('prefix'),'] §r',s))}catch{}};
// Stable, local numbers let a player match a lamp in the world to the menu.
function freeNumber(lamps){
 const used=new Set(lamps.map(l=>l.number));
 let number=1;while(used.has(number))number++;
 return number;
}
function numberLamps(c){
 const seen=new Set();
 for(const l of Object.values(c.lamps)){
  if(!Number.isInteger(l.number)||l.number<1||l.number>MAX_LAMPS||seen.has(l.number))delete l.number;
  else seen.add(l.number);
 }
 for(const l of Object.values(c.lamps))if(!l.number)l.number=freeNumber(Object.values(c.lamps));
}
const fail=(id)=>Object.assign(new Error(id),{localKey:id});
const unexpected=(p,err)=>{msg(p,tr(err.localKey??'error'));if(!err.localKey)console.warn('[ChinaTraffic] '+String(err));};
const loc=(b)=>({x:b.x,y:b.y,z:b.z});
const now=()=>system.currentTick;
const cabinetChunkIndex=new WeakMap();
const save=(id,c)=>{cabinetChunkIndex.delete(c);world.setDynamicProperty(STORE+id,JSON.stringify(c));boxes.set(id,c);waves.index(id,c.wave)};
const dimensions=new Map();
function dimensionAt(d){
 let dim=dimensions.get(d);
 if(!dim){dim=world.getDimension(d.replace(/^minecraft:/,''));dimensions.set(d,dim);}
 return dim;
}
let chunkPass;
function chunkAvailable(d,p){
 if(!chunkPass)return true;
 const id=d+':'+Math.floor(p.x/16)+','+Math.floor(p.z/16);
 if(chunkPass.has(id))return chunkPass.get(id);
 let yes=true;
 try{const dim=dimensionAt(d);if(typeof dim.isChunkLoaded==='function')yes=dim.isChunkLoaded(p)!==false;}catch{}
 chunkPass.set(id,yes);
 return yes;
}
const blockAt=(d,p)=>{try{return chunkAvailable(d,p)?dimensionAt(d).getBlock(p):undefined}catch{return undefined}};
function cabinetChunks(c){
 const cached=cabinetChunkIndex.get(c);
 if(cached&&cached.rev===c.rev)return cached.positions;
 const seen=new Set(),positions=[];
 const add=p=>{const k=Math.floor(p.x/16)+','+Math.floor(p.z/16);if(!seen.has(k)){seen.add(k);positions.push(p);}};
 add(c.p);for(const l of Object.values(c.lamps??{}))add(l.p);for(const l of Object.values(c.devices??{}))add(l.p);
 cabinetChunkIndex.set(c,{rev:c.rev,positions});return positions;
}
function entirelyUnloaded(c){
 if(chunkAvailable(c.d,c.p))return false;
 const positions=cabinetChunks(c);
 for(let i=1;i<positions.length;i++)if(chunkAvailable(c.d,positions[i]))return false;
 return true;
}
const loaded=(d,p,type)=>lampType(blockAt(d,p))===type;
const cabinetLoaded=(d,p)=>isCabinetType(blockAt(d,p)?.typeId);

const lampVisuals=new Map();
function setAspect(b,aspect,number=null,glyph=null,direction,countdownRemoved,before,id,hideDigit,digitAspect=aspect){
 try{
  before??=b.permutation;
  const target=id??key(b.dimension.id,loc(b)),type=lampType(b),rawType=b.typeId;
  // The audible phase receives the exact physical output, including green blink off.
  pedestrianSpeaker.update(target,b,aspect);
  let memo=lampVisuals.get(target),states;
  const fitted=typeof countdownRemoved==='boolean'?before.getState(COUNTDOWN_FITTED):undefined;
  if(memo&&memo.rawType===rawType&&memo.aspect===aspect&&memo.glyph===glyph&&memo.direction===direction&&memo.fitted===fitted&&memo.removed===countdownRemoved){
   // Match only the facet states we own. Unrelated orientation, frame and mount updates are untouched.
   if(!hasOptic(b)&&typeof before.matches==='function'&&before.matches(rawType,memo.states)){
    if(hideDigit)digits.hide(target);
    else if(typeof number==='number'||memo.hadDigits)digits.update(target,b,digitAspect,countdownRemoved?null:number,before);
    memo.hadDigits=hideDigit||typeof number==='number';
    return;
   }
   states=memo.states;
  }else{
   states={};
   if(isBus(type)){
    const view=glyph??'round',pair=/^(.*)_(r|u|ru)$/.exec(view);
    states=busFields(pair?.[1]??view,pair?.[2]??'base',aspect);
   }else {states['ct:aspect']=aspect;if(isLedGuide(type))states['ct:led_direction']=direction==='right'?'right':'straight';}
   if(typeof fitted==='boolean')states[COUNTDOWN_FITTED]=!countdownRemoved;
   if(direction){
    const shape=signalKind(type)==='ct:bicycle'?'ct:bicycle_direction':'ct:signal_direction';
    if(before.getState(shape)!==undefined)states[shape]=direction;
   }
  }
  const perm=paintOptic(b,states,bindings.has(target),before);
  if(hideDigit)digits.hide(target);else digits.update(target,b,digitAspect,countdownRemoved?null:number,perm);
  // Only bound lamps are retained. Standalone lamps can be arbitrarily numerous.
  if(bindings.has(target))lampVisuals.set(target,{rawType,aspect,glyph,direction,fitted,removed:countdownRemoved,states,hadDigits:hideDigit||typeof number==='number'});

 }catch{}
}
// Only hide the right green visual once the matching, powered guide output
// succeeded in paintOptic. A lost/failed entity falls back to the normal arrow.
function applyGuideGrants(guideGrants,grants,timed,liveLamps,faces,color){
 const ledTakeovers=new Set();
 for(const out of guideGrants){
  setAspect(...out);
  const id=ledGuideTarget(timed,liveLamps[out[7]]);
  try{if(id&&getSignalDirection(timed.lamps[id])==='right'&&out[0].permutation.getState('ct:optic_mode')===2&&readOptic(out[0],'ct:aspect')==='green'&&readOptic(out[0],'ct:led_direction')==='right')ledTakeovers.add(id);}catch{}
 }
 for(const out of grants){
  if(ledTakeovers.has(out[7])){out[9]=out[1];out[1]='dark';if(faces[out[7]])color[out[7]]='dark';}
  setAspect(...out);
 }
}
function rest(b,k=key(b.dimension.id,loc(b)),type=lampType(b),tick=now()){
 // Newly placed and unbound lamps stay dark until a controller is configured.
 if(type===DUAL){paintDual(b,'red','red',false);return;}
 const aspect='dark';
 let glyph=null;
 if(isBus(type)){
  const stored=busIdleArrow.get(k),prev=busSymbol(opticalView(b))??'round';
  const base=prev.replace(/_(r|u|ru)$/,'');
  if(!stored&&!['priority_round','round'].includes(base)&&DIRECTIONS.includes(base))
   setLocalLampEntry(busIdleArrow,BUS_IDLE_ARROW,k,base);
  glyph='priority_round';
 }
 setAspect(b,aspect,null,glyph,undefined,undefined,undefined,k);
}
function tickLooseLamp(block){
 if(!ready||!block)return;
 const type=lampType(block);
 if(!isLamp(type))return;
 const k=key(block.dimension.id,loc(block));
 if(bindings.has(k))return;
 // Unbound lights normally already have their default dark permutation.
 // Avoid rebuilding it or touching renderer state on every maintenance tick.
 const p=block.permutation;
 if(hasOptic(block)&&p.getState('ct:optic_mode')===0){clearOptic(k);return;}
 if(isBus(type)){
  const dark=busFields('priority_round','base','dark');
  if(typeof p.matches==='function'&&p.matches(block.typeId,dark))return;
 }else if(type!==DUAL&&p.getState('ct:aspect')==='dark')return;
 rest(block,k,type);
}
function reset(id,d,p){
 clearOptic(id);
 lampVisuals.delete(id);
 digits.clear(id);
 const b=blockAt(d,p);
 if(b){if(isLamp(lampType(b)))rest(b);closeMount.updateDigit(d,p,'dark',null);return;}
 const r={d,p};resets.set(id,r);world.setDynamicProperty(VOID+id,JSON.stringify(r));
}
function unbind(c,id,pruneEmpty=false){
 const l=c.lamps[id];if(!l)return;
 const wasOwner=bindings.get(id)===key(c.d,c.p);
 detach(c,id,pruneEmpty);if(wasOwner){bindings.delete(id);reset(id,c.d,l.p);}
}
function stopAndRestart(c){
 const restart=c.running;c.start=now()+40;
 if(restart&&!c.phases.some(p=>p.lamps.length))c.running=false;
}
function change(id,snapshot,rev,fn,restart=true){
 const c=boxes.get(id);
 if(!c||c!==snapshot||c.rev!==rev||!cabinetLoaded(c.d,c.p))throw fail('stale');
 const next=JSON.parse(JSON.stringify(c));
 fn(next);next.rev++;if(restart)stopAndRestart(next);
 save(id,next);refresh(next);return next;
}
function invalidateLamp(id){
 clearOptic(id);
 lampVisuals.delete(id);
 for(const edit of edits)if(edit.k===id)edit.invalid=true;
 for(const s of sessions.values())if(s.items.has(id))s.invalid=true;
}
// Optional equipment is independent of lamps, groups, signal phases and digits.
const monitorOwners=new Map(),monitorResets=new Map(),monitorDue=new Map();
const MONITOR_RESET='ct:monitor_reset/';
let monitorsAvailable=false;
function monitorName(type){return tr('monitor_'+monitoringDevices.get(type));}
function setMonitor(block,on){
 const s=block.permutation;
 const old=s.getState(monitorState);
 if(typeof old!=='boolean')return false;
 if(old!==on)block.setPermutation(s.withState(monitorState,on));
 return true;
}
function clearMonitor(k,d,device){
 monitorOwners.delete(k);
 const b=blockAt(d,device.p);
 if(b){if(lampType(b)===device.type)setMonitor(b,false);return;}
 const pending={d,p:device.p,type:device.type};
 world.setDynamicProperty(MONITOR_RESET+k,JSON.stringify(pending));
 monitorResets.set(k,pending);
}
function monitorMissing(k){
 const id=monitorOwners.get(k),c=boxes.get(id);
 if(!c?.devices?.[k])return;
 const next={...c,devices:{...c.devices},rev:c.rev+1};
 delete next.devices[k];save(id,next);monitorOwners.delete(k);
}
function updateMonitors(id,c,tick,force){
 if(!c.devices||(!force&&tick<(monitorDue.get(id)??0)))return;
 monitorDue.set(id,tick+20);
 let changed=false;
 for(const [k,r] of Object.entries(c.devices)){
  if(monitorOwners.get(k)!==id)continue;
  const b=blockAt(c.d,r.p);
  if(!b)continue;
  if(lampType(b)!==r.type){delete c.devices[k];monitorOwners.delete(k);changed=true;continue;}
  try{setMonitor(b,r.on===true&&!c.powerOff&&!(powerHold.get(id)>tick));}catch{}
 }
 if(changed){c.rev++;save(id,c);}
}
function restoreMonitors(){
 monitorsAvailable=[...monitoringDevices.keys()].some(type=>{
  try{return !!BlockTypes.get(type)&&typeof BlockPermutation.resolve(type).getState(monitorState)==='boolean';}catch{return false;}
 });
 if(!monitorsAvailable)return;
 for(const [id,c] of boxes){
  for(const [k,r] of Object.entries(c.devices??{})){
   if(r?.p&&monitoringDevices.has(r.type)&&k===key(c.d,r.p)&&within(c.p,r.p)&&!monitorOwners.has(k))monitorOwners.set(k,id);
  }
 }
}
function cabinetSummary(c,id){
 const lampCount=Object.keys(c.lamps??{}).filter(k=>bindings.get(k)===id).length;
 const deviceCount=Object.keys(c.devices??{}).filter(k=>monitorOwners.get(k)===id).length;
 return tr('boundSummary',lampCount,deviceCount);
}
function monitorButton(m){
 if(monitorsAvailable)m.section(tr('monitorTitle')).action('monitorMenu');
}
async function monitorMenu(player,id,c,rev){
 const rows=Object.entries(c.devices??{}).filter(([k])=>monitorOwners.get(k)===id);
 const actions=rows.length<MAX_LAMPS?[['monitorAdd',tr('monitorAdd')]]:[];
 const pick=await choose(player,tr('monitorTitle'),rows.map(([k,r])=>[k,raw(monitorName(r.type),' · ',coord(r.p),' · ',tr(r.on?'uiEnabled':'uiDisabled'))]),{hint:tr('monitorHint'),actions});
 if(pick==='back')return;
 if(!canOperateOpenCabinet(player,id)||boxes.get(id)!==c||c.rev!==rev)throw fail('stale');
 if(pick==='monitorAdd'){
  sessions.set(player.id,{id,box:c,rev,monitor:true,items:new Map()});
  msg(player,tr('monitorSelect'));return true;
 }
 const r=c.devices[pick],on=new ObservableBoolean(!!r.on,writable);
 const m=new Menu(player,monitorName(r.type)).text(tr('monitorHint')).separate();
 m.add('toggle');m.form.toggle(tr('monitorOn'),on);
 const result=await m.action('uiSave').action('monitorRemove').back().show();
 if(result==='back')return;
 if(!canOperateOpenCabinet(player,id)||monitorOwners.get(pick)!==id||player.dimension.id!==c.d)throw fail('stale');
 if(result==='monitorRemove'){
  change(id,c,rev,b=>{delete b.devices[pick];},false);
  clearMonitor(pick,c.d,r);
 }else{
  if(!loaded(c.d,r.p,r.type))throw fail('stale');
  change(id,c,rev,b=>{b.devices[pick].on=on.getData();},false);
 }
}
function monitorDraft(player,s){
 const {id,box:c,rev}=s;
 if(sessions.get(player.id)!==s||s.invalid||liveBox(player,id)!==c||c.rev!==rev||player.dimension.id!==c.d)throw fail('lostDraft');
 if(!cabinetDoor.isOpen(blockAt(c.d,c.p)))throw fail('cabinetOpenFirst');
 return c;
}
function toggleMonitor(player,s,k,{d,p,type}){
 const c=monitorDraft(player,s),{items}=s;
 if(items.delete(k)){msg(player,tr('monitorUnpicked',items.size,coord(c.p)));return;}
 if(c.d!==d||!within(c.p,p))throw fail('tooFar');
 if(monitorOwners.has(k)){msg(player,tr(monitorOwners.get(k)===s.id?'alreadyHere':'assigned',coord(c.p)));return;}
 if(Object.keys(c.devices??{}).length+items.size>=MAX_LAMPS){msg(player,tr('monitorLimit',MAX_LAMPS));return;}
 const block=blockAt(d,p);
 if(!canBind(blockAt(c.d,c.p)?.typeId,type)||block?.typeId!==type||typeof block.permutation.getState(monitorState)!=='boolean')throw fail('stale');
 items.set(k,{d,p,type});
 msg(player,tr('monitorPicked',items.size,coord(c.p)));
}
function commitMonitors(player,s){
 const {id,rev,items}=s,c=monitorDraft(player,s),cabinet=blockAt(c.d,c.p),devices=[];
 if(!items.size||Object.keys(c.devices??{}).length+items.size>MAX_LAMPS)throw fail('lostDraft');
 for(const [k,{d,p,type}] of items){
  const block=blockAt(d,p);
  if(d!==c.d||k!==key(d,p)||!within(c.p,p)||monitorOwners.has(k)||Object.hasOwn(c.devices??{},k)||
    !canBind(cabinet.typeId,type)||block?.typeId!==type)throw fail('lostDraft');
  const on=block.permutation.getState(monitorState);
  if(typeof on!=='boolean')throw fail('lostDraft');
  devices.push([k,{type,p,on}]);
 }
 const next=change(id,c,rev,b=>{b.devices??={};for(const [k,r] of devices)b.devices[k]=r;},false);
 for(const [k] of devices)monitorOwners.set(k,id);
 updateMonitors(id,next,now(),true);
 msg(player,tr('monitorDone',devices.length));
}
async function reviewMonitors(player,s,pick=choose){
 let keep=false;
 try{
  const c=monitorDraft(player,s),{items}=s;
  while(true){
   const actions=[['cancel',tr('cancel')]];
   if(items.size)actions.unshift(['commit',tr('monitorCommit',items.size)]);
   const result=await pick(player,tr('monitorAdd'),[...items].map(([k,r])=>[k,raw(monitorName(r.type),' / ',coord(r.p))]),
    {hint:tr('monitorReview',coord(c.p)),actions,backLabel:'monitorMore'});
   if(result==='back'){monitorDraft(player,s);keep=true;msg(player,tr('monitorSelect'));return;}
   if(result==='cancel')return;
   if(items.delete(result))continue;
   if(result==='commit')commitMonitors(player,s);
   return;
  }
 }finally{if(!keep&&sessions.get(player.id)===s)endFlameSelection(player.id);}
}

function removeBox(id,c){
 monitorDue.delete(id);
 for(const [k,r] of Object.entries(c.devices??{}))if(monitorOwners.get(k)===id)clearMonitor(k,c.d,r);
 powerHold.delete(id);
 for(const [who,s] of sessions)if(s.id===id)endFlameSelection(who);
 for(const k of Object.keys(c.lamps))unbind(c,k);
 boxes.delete(id);world.setDynamicProperty(STORE+id,undefined);
 // Break the old association even if the same owner rebuilds on this block.
 for(const host of waves.remove(id)){
  const old=boxes.get(host);
  if(old?.wave){const next={...old,rev:old.rev+1};delete next.wave;save(host,next);}
 }
}
// VV point lights may arrive a little later than entity colours. Compensate
// only at a predictable scheduled phase boundary; never move the phase clock.
const VV_POINT_LEAD=5;
let lastPhasePoll;
function schedulePointLead(c,controller,tick,timed,plan,nextRefresh,snapshot){
 if(!Number.isInteger(lastPhasePoll)||!snapshot.ready||!c.running||c.powerOff||c.flashYellow||
    powerHold.has(controller)||waves.has(controller)||!plan.valid||!snapshot.f.phase)return;
 const due=lastPhasePoll+Math.max(1,Math.ceil((nextRefresh-lastPhasePoll)/5))*5;
 const delay=due-VV_POINT_LEAD-tick;if(delay<0)return;
 const next=phaseFrame(timed,due,plan),future={...timed,lookup:{}},rows=[];
 const guideTargets=new Set(Object.values(plan.live).filter(l=>isLedGuide(l.type)).map(l=>ledGuideTarget(timed,l)));
 for(const [k,l] of Object.entries(plan.live)){
  if(!isSignal(l.type)||isLaneIndicator(l.type)||guideTargets.has(k)||!hasPower(k,l.type))continue;
  const memo=lampVisuals.get(k);if(!memo)continue;
  const out=display(future,next,k,l);if(out.aspect===memo.aspect)continue;
  const states=isBus(l.type)?(()=>{const view=out.glyph??'round',pair=/^(.*)_(r|u|ru)$/.exec(view);return busFields(pair?.[1]??view,pair?.[2]??'base',out.aspect);})():{'ct:aspect':out.aspect};
  rows.push({k,l,memo,states});
 }
 if(!rows.length)return;
 const applyLead=()=>{
  const n=now();
  if(n!==due-VV_POINT_LEAD||boxes.get(controller)!==c||observed(c)!==snapshot||
     phasePowerEpoch!==snapshot.powerEpoch||c.start!==snapshot.start||!c.running||
     c.powerOff||c.flashYellow||powerHold.has(controller)||waves.has(controller)||
     !isCabinetType(lampType(blockAt(c.d,c.p))))return;
  for(const {k,l,memo,states} of rows){
   if(bindings.get(k)!==controller||lampVisuals.get(k)!==memo||!hasPower(k,l.type))continue;
   const b=blockAt(c.d,l.p);if(!b||lampType(b)!==l.type||b.typeId!==memo.rawType)continue;
   if(b.permutation.getState('minecraft:cardinal_direction')!==snapshot.faces[k])continue;
   leadOpticPoints(b,states);
  }
 };
 // Five ticks equals the phase poll cadence: when already at the lead tick,
 // apply synchronously after the current refresh, never skip the boundary.
 if(delay===0)applyLead();else system.runTimeout(applyLead,delay);
}
function refresh(c,b=blockAt(c.d,c.p),periodic=false){
 let migrated=false;
 const tick=now();
 const controller=key(c.d,c.p);
 if(monitorsAvailable&&c.devices)updateMonitors(controller,c,tick,!periodic);
 // Player events cover normal breaking; this also notices explosions, /setblock and structures in loaded chunks.
 const destroyed=[],loadedTargets=new Map();
 let entries=Object.entries(c.lamps),dim;
 try{dim=b?.dimension??dimensionAt(c.d);}catch{}
 for(const [k,l] of entries)if(bindings.get(k)===controller){
  let target;
  try{if(chunkAvailable(c.d,l.p))target=dim?.getBlock(l.p);}catch{}
  if(target)loadedTargets.set(k,target);
  const found=lampType(target);
  if(target&&found!==l.type&&!(l.direction&&found===universalMotorType(l.type)))destroyed.push(k);
 }
 if(destroyed.length){const affectsCycle=destroyed.some(k=>!(isWarningBeacon(c.lamps[k]?.type)||isRailSignal(c.lamps[k]?.type)));for(const k of destroyed)unbind(c,k,true);c.rev++;if(affectsCycle)stopAndRestart(c);save(controller,c);}
 if(destroyed.length)entries=Object.entries(c.lamps);
 const faces={},color={},previewGlyphs={},previewDuals={},states={};
 const coordinated=waves.has(controller),last=coordinated&&observed(c);
 let timedLane=false,sameFaces=!!last?.schedule&&!destroyed.length;
 for(const [k,l] of entries){
  const target=loadedTargets.get(k);
  if(target)states[k]=target.permutation;
  const face=states[k]?.getState('minecraft:cardinal_direction');
  if(sameFaces&&last.faces[k]!==face)sameFaces=false;
  if(isLaneIndicator(l.type)&&laneMode(l)==='window')timedLane=true;
  if(sides.includes(face))faces[k]=face;
 }
 const delay=powerHold.get(controller)??0;
 if(delay&&tick>=delay)powerHold.delete(controller);
 const restoring=delay>tick;
 const laneWorldTick=timedLane?readWorldTime():undefined;
 const plan=phasePlan(c,entries,faces,phasePowerEpoch,live=>withBusPriority(activeCycle({...c,lamps:live})));
 const liveLamps=plan.live,timed={...c,phases:plan.phases,lamps:plan.lamps,lookup:plan.lookup,start:Math.max(c.start??0,delay),laneWorldTick,laneHold:restoring||!isCabinetType(lampType(b)),beaconTick:tick,beaconHold:restoring||!isCabinetType(lampType(b))};
 waves.apply(controller,timed,tick);
 const f=b&&!isCabinetType(lampType(b))?{segment:'red',phase:null}:phaseFrame(timed,tick,plan);
 const grants=[],guideGrants=[];
 for(const [k,l] of entries){
  if(bindings.get(k)!==controller)continue;
  const target=loadedTargets.get(k);if(!target){digits.clear(k);clearOptic(k);continue;}
  const direction=getSignalDirection(l);
  const replacement=l.direction&&universalMotorType(l.type);
  if(replacement&&l.type!==replacement){
   // The position is the binding identity. Migrate a legacy model in place on explicit direction edit.
   if(lampType(target)===l.type){
    try{
     const facing=faces[k];
     const states={'ct:signal_direction':direction};
     if(facing)states['minecraft:cardinal_direction']=facing;
     const fitted=target.permutation.getState(COUNTDOWN_FITTED);if(fitted===false)states[COUNTDOWN_FITTED]=false;
     const trim=frameColor(target.permutation);
     target.setPermutation(framed(BlockPermutation,replacement,states,trim));
    }catch{}
   }
   if(lampType(target)===replacement){l.type=replacement;states[k]=target.permutation;migrated=true;}
  }
  if(lampType(target)!==l.type){digits.clear(k);clearOptic(k);continue;}
  // Import physical hardware state across unbind/rebind and older saved controller data.
  if(hasRemovableCounter(l.type)&&l.countdownRemoved===undefined&&states[k].getState(COUNTDOWN_FITTED)===false){
   updateCounterHardware(l,true);if(liveLamps[k]!==l)updateCounterHardware(liveLamps[k],true);migrated=true;
  }
  if(l.type===DUAL){const sides=outputDual(l,hasPower(k,l.type)&&!c.powerOff,restoring||!isCabinetType(lampType(b)));paintDual(target,...sides);if(faces[k]){previewDuals[k]=sides;color[k]="dark";}continue;}
  const shown=migrated?display({...timed,lookup:{}},f,k,liveLamps[k]):phaseDisplay(plan,timed,f,k,liveLamps[k]);
   const blink=c.flashYellow&&!c.powerOff&&!restoring&&!isLaneIndicator(l.type)&&!isWarningBeacon(l.type)&&l.type!==RAIL_CROSSING;
   const warning=blink?(isLedGuide(l.type)?{...shown,aspect:shown.glyph&&tick%20<10?'yellow':'dark',number:null}:warningDisplay(l,tick)):null;
   const signal=warning&&isBus(l.type)?{...warning,glyph:'priority_round'+(shown.glyph.match(/_(r|u|ru)$/)?.[0]??'')}:warning??shown;
   const {aspect,number,glyph}=hasPower(k,l.type)?signal:{...signal,aspect:'dark',number:null};
  if(isMountedSignal(l.type))closeMount.updateDigit(c.d,l.p,null,null);
  if(faces[k]){color[k]=previewAspect(l.type,aspect);if(glyph)previewGlyphs[k]=glyph;}
  const symbol=direction??l.bicycleDirection??(isLedGuide(l.type)?glyph:undefined);
  const out=[target,aspect,number,glyph,symbol,hasRemovableCounter(l.type)?l.countdownRemoved===true:undefined,states[k],k,!blink&&aspect==="yellow"&&number==null&&countdownSwitchState(l)===true&&!isTimer(l.type)];
  if(aspect==='green')(isLedGuide(l.type)?guideGrants:grants).push(out);else setAspect(...out);
 }
 // Stop/amber aspects already applied. Grant guidance greens before visual
 // motor greens, without changing phase membership, elapsed time or power.
 applyGuideGrants(guideGrants,grants,timed,liveLamps,faces,color);
 if(migrated){invalidatePhasePlan(c);save(controller,c);}
 const schedule=coordinated?(sameFaces&&last.rev===c.rev&&last.plan===plan?last.schedule:waveSchedule(timed.busPriority?{...timed,busPriority:false}:timed,faces)):undefined;
 const special=coordinated||restoring||c.flashYellow||Object.keys(c.devices??{}).length>0||entries.some(([,l])=>isRailSignal(l.type)||isWarningBeacon(l.type)||isLaneIndicator(l.type));
 const nextRefresh=ordinaryDeadline(tick,f,plan,timed,special);
 const snapshot={rev:c.rev,f,faces,color,previewGlyphs,previewDuals,type:lampType(b),schedule,plan,nextRefresh,powerEpoch:phasePowerEpoch,start:c.start,running:c.running,off:c.powerOff,flash:c.flashYellow,
  ready:!!b&&!restoring&&loadedTargets.size===entries.length&&!destroyed.length};
 lampObservation.set(c,snapshot);
 schedulePointLead(c,controller,tick,timed,plan,nextRefresh,snapshot);
}
world.afterEvents.worldLoad.subscribe(()=>{
 const mountIds=[],speakerIds=[],other=[];
 for(const id of world.getDynamicPropertyIds()){
  if(id.startsWith('ct:close_mount/')||id.startsWith('ct:close_mount_digit_reset/'))mountIds.push(id);
  else if(id.startsWith('ct:ped_speaker/'))speakerIds.push(id);
  else if(id.startsWith(STORE)||id.startsWith(VOID)||id.startsWith(MONITOR_RESET)||id.startsWith(LAMP_OFF)||id.startsWith(BUS_IDLE_ARROW))other.push(id);
 }
 for(const id of other.sort()){
  if(id.startsWith(LAMP_OFF)){
   const type=world.getDynamicProperty(id);if(typeof type==='string'&&isLamp(type))lampOff.set(id.slice(LAMP_OFF.length),type);continue;
  }
  if(id.startsWith(BUS_IDLE_ARROW)){
   const glyph=world.getDynamicProperty(id);if(DIRECTIONS.includes(glyph))busIdleArrow.set(id.slice(BUS_IDLE_ARROW.length),glyph);continue;
  }
  if(id.startsWith(MONITOR_RESET)){
   try{const r=JSON.parse(world.getDynamicProperty(id));if(monitoringDevices.has(r.type)&&r.p&&id===MONITOR_RESET+key(r.d,r.p))monitorResets.set(key(r.d,r.p),r);}catch{}
   continue;
  }
  if(!id.startsWith(STORE)&&!id.startsWith(VOID))continue;
  try{
   const c=JSON.parse(world.getDynamicProperty(id));
   if(id.startsWith(VOID)){resets.set(id.slice(VOID.length),c);continue;}
   numberLamps(c);
   const k=id.slice(STORE.length);if(c.running)c.start=now()+40;
   let repaired=removeLanePhaseMembers(c);
   for(const [lamp,l] of Object.entries(c.lamps)){
    if(bindings.has(lamp)||lamp!==key(c.d,l.p)){detach(c,lamp);repaired=true;}
    else {bindings.set(lamp,k);if(l.type===DUAL){l.dual=resetDual(l);repaired=true;}}
   }
   if(repaired){c.rev++;if(!c.phases.some(p=>p.lamps.length))c.running=false;save(k,c);}else boxes.set(k,c);
  }catch(e){console.warn('[交通信号] 不能读取路口设置 '+id+': '+e)}
 }
 for(const [id,c] of boxes)if(c.wave)waves.index(id,c.wave);
 restoreMonitors();traffic.load();closeMount.load(mountIds);pedestrianSpeaker.load(speakerIds);ready=true;
});
system.runInterval(()=>{
 if(!ready)return;
 lastPhasePoll=now();
 if(trafficForms.size||trafficDoors.size)sweepTrafficAccess();
 chunkPass=new Map();
 try {
 closeMount.step(now());
 if(now()%20<5&&monitorsAvailable)for(const [k,r] of monitorResets){
  const b=blockAt(r.d,r.p);
  if(!b&&!monitorOwners.has(k))continue;
  if(!monitorOwners.has(k)&&lampType(b)===r.type)setMonitor(b,false);
  world.setDynamicProperty(MONITOR_RESET+k,undefined);monitorResets.delete(k);
 }
 if(now()%20<5)for(const [k,r] of resets){
  const b=blockAt(r.d,r.p);
  if(!b&&!bindings.has(k))continue;
  if(b&&!bindings.has(k)&&isLamp(lampType(b)))rest(b);
  resets.delete(k);world.setDynamicProperty(VOID+k,undefined);
 }
 for(const [id,c] of boxes){
  if(entirelyUnloaded(c)){
   if(lampObservation.has(c)){lampObservation.delete(c);for(const k of Object.keys(c.lamps)){digits.clear(k);clearOptic(k);}}
   continue;
  }
  // Active signals, flashers, rails, lanes and coordinated junctions
  // keep the original five-tick timing. Only stopped static cabinets
  // are audited once per second, staggered by coordinate.
  if(!c.running&&!c.flashYellow&&!powerHold.has(id)&&!waves.has(id)&&
     !Object.values(c.lamps).some(l=>isRailSignal(l.type)||isWarningBeacon(l.type)||isLaneIndicator(l.type))&&
     observed(c)&&Math.floor(now()/5)%4!==((c.p.x+c.p.z)%4+4)%4)continue;
  if(canSkipOrdinary(now(),c,observed(c),phasePowerEpoch,powerHold.has(id),waves.has(id)))continue;
  const b=blockAt(c.d,c.p);
  if(b&&!isCabinetType(lampType(b))){removeBox(id,c);continue}
  refresh(c,b,true);
 }
 waves.sync((id,c)=>observed(c));
 } finally {chunkPass=undefined;}
},5);
system.runInterval(()=>{if(ready)pedestrianSpeaker.tick(now());},1);
system.runInterval(()=>{
 if(ready)tickBoundFlames({world,traffic,boxes,bindings,monitorOwners,readBlock:blockAt,lampType,sessions,canBind,within,key,makeVolume:(a,b)=>new BlockVolume(a,b),now:now()});
},10);

world.afterEvents.playerPlaceBlock.subscribe(({player,block})=>{
 {const d=block.dimension.id,p=loc(block),id=key(d,p);flameCandidateChanged(d,id,p,block.typeId);removeFlameAt(d,id,()=>new Map(world.getAllPlayers().map(p=>[p.id,p])));}
 const type=lampType(block),placed=frameColor(block.permutation);
 pedestrianSpeaker.forget(key(block.dimension.id,loc(block)));
 if(placed!==undefined&&placed!=='none')block.setPermutation(changeFrame(BlockPermutation,block.permutation,'none'));
 if(monitoringDevices.has(type)){
   const k=key(block.dimension.id,loc(block));invalidateLamp(k);monitorMissing(k);return;
  }poleNeighbourChange(block,type,resolveSlope);try{refreshCabinetOnSlope(block.above());}catch{};if(!isCabinetType(type)&&type!==CLOSE_MOUNT&&!isLamp(type))return;
 const d=block.dimension.id,p=loc(block),id=key(d,p);
 if(type===CLOSE_MOUNT){closeMount.removed(d,p);return;}
 if(isCabinetType(type)){const c=boxes.get(id);if(c)removeBox(id,c);save(id,fresh(d,p,player.id));}
 else {forgetLampPower(id);invalidateLamp(id);const target=bindings.get(id),c=boxes.get(target);if(c){const affectsCycle=!(isWarningBeacon(c.lamps[id]?.type)||isRailSignal(c.lamps[id]?.type));unbind(c,id,true);c.rev++;if(affectsCycle)stopAndRestart(c);save(target,c);refresh(c);}rest(block);}
});
world.afterEvents.playerBreakBlock.subscribe(({player,block,brokenBlockPermutation})=>{
 {const d=block.dimension.id,p=loc(block),id=key(d,p);flameCandidateChanged(d,id,p,undefined);removeFlameAt(d,id,()=>new Map(world.getAllPlayers().map(p=>[p.id,p])));}
 const type=frameKind(brokenBlockPermutation.type.id);
 if(acceptsSpeaker(type)&&pedestrianSpeaker.forget(key(block.dimension.id,loc(block)))&&String(player?.getGameMode?.()??'').toLowerCase()==='survival')
  try{block.dimension.spawnItem(new ItemStack(SPEAKER_ITEM,1),block.location);}catch{}
 if(monitoringDevices.has(type)){
   const k=key(block.dimension.id,loc(block));invalidateLamp(k);monitorMissing(k);return;
  }poleNeighbourChange(block,type,resolveSlope);try{refreshCabinetOnSlope(block.above());}catch{};if(!isCabinetType(type)&&type!==CLOSE_MOUNT&&!isLamp(type))return;
 closeMount.removed(block.dimension.id,loc(block),brokenBlockPermutation);
 if(type===CLOSE_MOUNT)return;
 const id=key(block.dimension.id,loc(block));
 if(isCabinetType(type)){cabinetDoor.forget(block.dimension.id,loc(block));const c=boxes.get(id);if(c)removeBox(id,c);return;}
 forgetLampPower(id);
 invalidateLamp(id);
 const controller=bindings.get(id),c=boxes.get(controller);
 if(c){const affectsCycle=!(isWarningBeacon(c.lamps[id]?.type)||isRailSignal(c.lamps[id]?.type));unbind(c,id,true);c.rev++;if(affectsCycle)stopAndRestart(c);save(controller,c);refresh(c);}
});
world.afterEvents.playerLeave.subscribe(({playerId})=>{{const online=new Map(world.getAllPlayers().map(p=>[p.id,p]));online.delete(playerId);removeFlameViewer(playerId,online);}for(const edit of edits)if(edit.player===playerId)edit.invalid=true;sessions.delete(playerId);doorSessions.get(playerId)?.();trafficForms.delete(playerId);trafficDoors.delete(playerId);ui.delete(playerId)});
world.beforeEvents.playerInteractWithBlock.subscribe(e=>{
 // Cabinet interactions consume the native before-event, even during startup,
 // while holding a placeable block/item, or on a held repeat. Never undo a
 // real placement afterwards and never synthesize a hand swing.
 const cabinetTarget=isCabinetType(e.block.typeId);
 if(cabinetTarget)e.cancel=true;
 if(!ready||cabinetTarget&&!e.isFirstEvent)return;
 let b=e.block,p=loc(b),type=lampType(b);const d=b.dimension.id,player=e.player;
 const link=e.itemStack?.typeId===LINKER;
 if(isPortable(type)&&link){
  e.cancel=true;
  if(e.isFirstEvent)system.run(()=>{
   if(ui.has(player.id))return;
   if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
   launchLamp(player,()=>portableUI({player,b,Menu,tr,fail,traffic,asString}));
  });
  return;
 }

 if((type===CLOSE_MOUNT||isMountedSignal(type))&&isLamp(frameKind(e.itemStack?.typeId))){
  const item=e.itemStack.typeId,face=String(e.blockFace).toLowerCase(),mount=closeMount.installTarget(d,p,face,player.location);
  if(type===CLOSE_MOUNT||mount){
   e.cancel=true;
   if(e.isFirstEvent&&mount)system.run(()=>{try{closeMount.attach(player,d,mount.p,mount.face,item);}catch(err){unexpected(player,err);}});
   return;
  }
 }
 if(type===CLOSE_MOUNT){
  const hit=closeMount.target(d,p,e.faceLocation,String(e.blockFace).toLowerCase());
  if(hit){b=hit;p=loc(b);type=lampType(b);}
 }
 const lamp=isLamp(type),sneak=player.isSneaking;
 const frameItem=e.itemStack?.typeId;
 if(!cabinetTarget&&frameItem===SPEAKER_ITEM){
  e.cancel=true;if(!e.isFirstEvent)return;
  const slot=player.selectedSlotIndex;
  system.run(()=>{try{installSpeakerItem(player,{d,p,type},slot);}catch(err){unexpected(player,err);}});
  return;
 }
 if(!cabinetTarget&&frameColors.has(frameItem)){
  e.cancel=true;if(!e.isFirstEvent)return;
  const slot=player.selectedSlotIndex;
  system.run(()=>{try{installFrameItem(player,{d,p,type},slot,frameItem);}catch(err){unexpected(player,err);}});
  return;
 }
 if(link&&monitorsAvailable&&monitoringDevices.has(type)){
  e.cancel=true;if(!e.isFirstEvent)return;
  system.run(()=>{
   if(ui.has(player.id))return;
   if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
   const s=sessions.get(player.id);
   if(!s?.monitor){msg(player,tr('monitorFirst'));return;}
   try{toggleMonitor(player,s,key(d,p),{d,p,type});}catch(err){unexpected(player,err);}
  });
  return;
 }
 if(!isCabinetType(type)&&!(lamp&&link)){
  return;
 }
 e.cancel=true;
 if(!e.isFirstEvent)return;
 system.run(()=>{
  try{
   if(!loaded(d,p,type))return;
   if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
   const id=key(d,p);
   if(ui.has(player.id))return;
    if(isCabinetType(type)){
     const target=blockAt(d,p);
     if(!target||lampType(target)!==type)return;
     let cabinet=boxes.get(id);
     if(!cabinet){cabinet=fresh(d,p,player.id);save(id,cabinet);}
     if(!traffic.canOpen(player,cabinet.owner)){msg(player,tr(traffic.enabled?'trafficDenied':'notOwner'));return;}
     if(!link){
      let touch=false;
      try{touch=String(player.inputInfo.lastInputModeUsed).toLowerCase()==='touch';}catch{}
      cabinetDoor.toggle(target,{playerId:player.id,touch});
      return;
     }
     if(!cabinetDoor.isOpen(target)){msg(player,tr('cabinetOpenFirst'));return;}
     b=target;
    }
   const session=sessions.get(player.id);
   if(lamp&&link&&sneak&&frameColor(b.permutation)!==undefined){
    launchLamp(player,()=>lampFrameMenu(player,id,{d,p,type}));return;
   }
   if(lamp&&link&&sneak){
    launchLamp(player,()=>isWarningBeacon(type)?editBeaconAppearance(player,id,d,p):directLamp(player,id,{d,p,type}));return;
   }
   if(isWarningBeacon(type)&&link&&!session){
    launchLamp(player,()=>editBeaconAppearance(player,id,d,p));return;
   }
   if(link&&sneak&&session){
    endFlameSelection(player.id);msg(player,tr('cleared'));return;
   }
   if(session){
    const c=liveBox(player,session.id);
    if(!c||session.invalid||session.box!==c||session.rev!==c.rev){
     endFlameSelection(player.id);throw fail('lostDraft');
    }
    if(session.monitor){
     if(!lamp&&id===session.id)launchCabinet(player,b,()=>reviewMonitors(player,session));
     else msg(player,tr(lamp?'monitorSelect':'wrongBox',...(lamp?[]:[coord(c.p)])));
     return;
    }
    if(lamp){
     if(session.scope===undefined&&!session.remove&&session.items.size&&bindings.get(id)===session.id&&!loaded(c.d,c.p,SMALL)){
      launchLamp(player,()=>groupPrompt(player,session.id,id,session));return;
     }
     if(link)toggleLamp(player,session,id,{d,p,type});
     return;
    }
    if(id!==session.id){msg(player,tr('wrongBox',coord(c.p)));return;}
    launchCabinet(player,b,()=>reviewLinks(player,session));
    return;
   }
   if(lamp){
    const owner=boxes.get(bindings.get(id));
     if(isTimer(type)&&!owner){launchLamp(player,()=>noBoxCountdownMenu(player,{d,p,type}));return;}
     if((isTimer(type)||isBus(type)||isLaneIndicator(type)||isWarningBeacon(type)||isRailSignal(type))&&owner){
      const boxId=bindings.get(id);if(liveBox(player,boxId)!==owner||!owner.lamps[id])throw fail('notOwner');
      launchLamp(player,()=>editLampOptions(player,boxId,owner,id,owner.lamps[id],owner.rev,true));return;
     }
    if(owner&&!traffic.canOpen(player,owner.owner))throw fail(traffic.enabled?'trafficDenied':'notOwner');
    launchLamp(player,()=>directLamp(player,id,{d,p,type}));return;
   }
   let c=boxes.get(id);
   if(!c){c=fresh(d,p,player.id);save(id,c)}
   if(!traffic.canOpen(player,c.owner)){msg(player,tr(traffic.enabled?'trafficDenied':'notOwner'));return;}
   launchCabinet(player,b,()=>openBox(player,id));
  }catch(err){unexpected(player,err)}
 });
});

// Stable server-ui 2.2–2.4 exposes native closeButton(), not constructor options.
// Explicit Back unwinds one screen; the native X abandons all uncommitted edits.
const CLOSED=Symbol('closed');
function canOperateOpenCabinet(player,id){const c=liveBox(player,id);return !!c&&cabinetDoor.isOpen(blockAt(c.d,c.p));}
function launchCabinet(player,block,work){
 const cabinetId=key(block.dimension.id,loc(block));
 if(!liveBox(player,cabinetId)){msg(player,tr('trafficDenied'));return;}
 if(!cabinetDoor.isOpen(block)){msg(player,tr('cabinetOpenFirst'));return;}
 const id=player.id;
 trafficDoors.set(id,{player,cabinetId});
 ui.add(id);
 const release=()=>{if(doorSessions.get(id)===release){doorSessions.delete(id);trafficDoors.delete(id);}};
 doorSessions.set(id,release);
 void work().catch(err=>{if(err!==CLOSED)unexpected(player,err);}).finally(()=>{if(doorSessions.get(id)===release)ui.delete(id);release();});
}
const PAGE_SIZE=6;
const writable={clientWritable:true};
class Menu {
 /* Xiyi DDUI sections */
 constructor(player,title){this.player=player;this.form=new CustomForm(player,title).closeButton();this.selected=undefined;this.count=0;this.lastKind=undefined;this.pendingRule=false;this.lastAction=undefined;}
 add(kind){
  if(this.pendingRule&&this.lastKind&&this.lastKind!=='header'&&this.lastKind!=='toggle'&&kind!=='toggle')this.form.divider?.();
  this.pendingRule=false;this.lastKind=kind;
 }
 text(s){this.add('text');this.form.label(s);return this;}
 separate(){if(this.lastKind&&this.lastKind!=='header')this.pendingRule=true;return this;}
 section(title,withRule=true){
  if(withRule)this.separate();
  this.add('header');
  if(typeof this.form.header==='function')this.form.header(title);else this.form.label(title);
  return this;
 }
 field(label,value){this.add('field');this.form.textField(label,value);return value;}
 toggle(label,on){
  const value=new ObservableBoolean(on,writable);
  this.add('toggle');this.form.toggle(label,value);return value;
 }
 select(label,rows,selected){
  if(!rows.length)return ()=>selected;
  const start=rows.findIndex(([id])=>id===selected);
  const value=new ObservableNumber(Math.max(0,start),writable);
  this.add('select');this.form.dropdown(label,value,rows.map(([,label],value)=>({label,value})));
  return ()=>rows[value.getData()]?.[0]??selected;
 }
 action(key,s=tr(key)){
  if(key==='uiSave'||key==='uiApplyDraft')this.separate();
  this.add('action');this.count++;
  this.lastAction=key;
  this.form.button(s,()=>{
   if(this.selected!==undefined)return;
   this.selected=key;
   try{this.form.close()}catch{this.selected=undefined;}
  });
  return this;
 }
 back(s=tr('back'),withRule=true){return this.action('back',s);}
 async show(){
  const p=this.player,pid=p.id;
  const allow=()=>{const door=trafficDoors.get(pid);return door?canOperateOpenCabinet(p,door.cabinetId):traffic.canUse(p);};
  if(!allow())throw fail('trafficDenied');
  const entry={p,form:this.form,allow};
  trafficForms.set(pid,entry);
  let why;
  try{why=await this.form.show();}finally{if(trafficForms.get(pid)===entry)trafficForms.delete(pid);}
  if(!allow())throw fail('trafficDenied');
  if(why===DataDrivenScreenClosedReason.UserBusy)throw fail('busy');
  if(this.selected===undefined)throw CLOSED;
  return this.selected;
 }
}
const compactType=(l)=>tr({
 'ct:motor':'uiMotor','ct:bicycle':'uiBike','ct:pedestrian':'uiWalk',
 'ct:lane_double':'dualLane','ct:motor_bus':'uiBus','ct:countdown':'uiCountdown','ct:countdown_single':'uiCountdownSingle','ct:led_guide':'ledGuide','ct:lane_indicator':'uiLaneIndicator','ct:warning_beacon':'uiWarningBeacon','ct:rail_crossing':'uiRailCrossing','ct:tram_signal':'uiTramSignal'
 }[isMotorSignal(l.type)?'ct:motor':signalKind(l.type)]??'uiMotor');
const bike=l=>signalKind(l?.type)==='ct:bicycle';
const bikeDirs=['straight','left','right'];
const lampArrow=l=>bike(l)?(l.bicycleDirection??'straight'):getSignalDirection(l)??(isBus(l.type)?l.busArrow??'round':undefined);
const arrowDirs=l=>bike(l)?bikeDirs:DIRECTIONS;
// Bus movement is a fallback for independently timed bus signals, not an
// ordinary lamp-face style. Linked buses derive the movement from their source.
function movementPicker(m,l,value,c){
 if(!value)return null;
 if(isBus(l.type)&&c&&busSources(c,l).length)return null;
 return m.select(tr(isBus(l.type)?'busIndependentDirection':'editDirection'),arrowDirs(l).map(v=>[v,tr('dir_'+v)]),value);
}
function sameLiveFacing(c,a,b){
 const side=a&&facing(c,a);
 return !!side&&!!b&&facing(c,b)===side;
}
function busFollowCandidates(c,k,direction){
 const source=c.lamps[k];
 if(!source||!isBus(source.type))return [];
 return Object.entries(c.lamps).filter(([id,l])=>id!==k&&getSignalDirection(l)===direction&&sameLiveFacing(c,source,l));
}
function timerFollowCandidates(c,k,d,follow){
 const source=c.lamps[k];
 return Object.entries(c.lamps).filter(([id,l])=>id!==k&&sameLiveFacing(c,source,l)&&(follow?
  id!==d.target&&isTurn(l)&&sameLampGroup(c,d.target,id):isSignal(l.type)&&!isLaneIndicator(l.type)));
}
const lampKind=l=>bike(l)?tr('bikeArrow',tr('dir_'+lampArrow(l))):getSignalDirection(l)?tr('dir_'+getSignalDirection(l)):compactType(l);
const compactLamp=l=>l.number?tr('numberKind',l.number,lampKind(l)):raw(lampKind(l),' ',coord(l.p));
const simpleLamp=l=>l?compactLamp(l):tr('unset');
const shortName=(name,n=16)=>Array.from(name??'').length>n?Array.from(name).slice(0,n).join('')+'…':name;
const shortPhase=(p,i)=>p.name?text(shortName(p.name)):tr('defaultPhase',i+1);
const readWorldTime=()=>{try{return world.getTimeOfDay();}catch{return undefined;}};
const formatLaneTime=x=>[Math.floor(x/60),x%60].map(n=>String(n).padStart(2,'0')).join(':');
const elapsedStatus=(c)=>{
 if(c.powerOff)return tr('powerCut');
 if((powerHold.get(key(c.d,c.p))??0)>now())return tr('waiting');
 if(c.flashYellow)return tr('flashMode');
 const f=observed(c)?.f??frame(withBusPriority(activeCycle(c)),now());
 if(!c.running){
  const tick=readWorldTime(),lanes=Object.values(c.lamps).filter(l=>isLaneIndicator(l.type)&&laneIsOpen(l,tick)).length;
  return lanes?tr('stoppedLaneOpen',lanes):tr('stopped');
 }
 if(!f.phase)return tr(withBusPriority(activeCycle(c)).phases.length?'waiting':'needSignals');
 const t=f.waveWait?Math.ceil(f.waveWait/20):Math.max(0,f.phase[f.segment]-Math.floor(f.elapsed/20));
 return tr('uiLiveStatus',f.phase.busLead?tr('busLead'):stepName(c,f.phase),tr(f.segment),t);
};
async function choose(player,title,rows,opts={}){
 const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
 let page=Math.min(pages-1,opts.cursor?.page??opts.page??0);
 while(true){
  if(opts.cursor)opts.cursor.page=page;
  const i=page*PAGE_SIZE, shown=rows.slice(i,i+PAGE_SIZE),m=new Menu(player,title);
  if(opts.hint)m.text(opts.hint);
  if(opts.audit)m.text(opts.audit);
  if(!rows.length&&!opts.hint)m.text(tr('emptyList'));
  if(pages>1)m.text(tr('pageOf',page+1,pages));
  for(const [key,label] of shown)m.action(key,label);
  if(shown.length&&(opts.actions?.length||pages>1))m.separate();
  for(const [key,label] of opts.actions??[])m.action(key,label);
  if(page>0)m.action('previousPage');
  if(page+1<pages)m.action('nextPage');
  const k=await m.back(tr(opts.backLabel??'back'),false).show();
  if(k==='previousPage'){page--;continue;}
  if(k==='nextPage'){page++;continue;}
  return k;
 }
}
async function confirm(player,title,summary){
 return await new Menu(player,title).text(summary).separate().action('confirm').action('cancel').show()==='confirm';
}
function liveBox(player,id){
 const c=boxes.get(id);
 return c&&cabinetLoaded(c.d,c.p)&&traffic.canOpen(player,c.owner)?c:undefined;
}
const sides=['north','east','south','west'];
const edits=new Set();
function placedLamp(d,p,type,b=blockAt(d,p)){
 if(lampType(b)!==type)throw fail('lostDraft');
 const l={p,type},v=b.permutation;
 if(hasRemovableCounter(type)&&v.getState(COUNTDOWN_FITTED)===false)updateCounterHardware(l,true);
 const facing=v.getState('minecraft:cardinal_direction');
 if(sides.includes(facing))l.mountFacing=facing;
 if(type===universalMotorType(type)){
  const direction=v.getState('ct:signal_direction');
  if(DIRECTIONS.includes(direction))l.direction=direction;
 }
 if(isBus(type)){const glyph=(busIdleArrow.get(key(d,p))??busSymbol(opticalView(b))??'round').replace(/_(r|u|ru)$/,'');l.busArrow=glyph==='priority_round'?'round':glyph;}
 if(bike(l)){
  const d=v.getState('ct:bicycle_direction');if(bikeDirs.includes(d))l.bicycleDirection=d;
 }
 return l;
}
function launchLamp(player,work){
 ui.add(player.id);
 void work().catch(e=>{if(e!==CLOSED)unexpected(player,e)}).finally(()=>ui.delete(player.id));
}
async function editBeaconAppearance(player,k,d,p,showFrame=false){
 const id=bindings.get(k),c=id?liveBox(player,id):null;
 if(id&&!c)throw fail('notOwner');
 const b=blockAt(d,p),solar=b?.permutation.getState('ct:solar');
 if(!isWarningBeacon(lampType(b))||typeof solar!=='boolean')throw fail('stale');
 const token={k,player:player.id,invalid:false};edits.add(token);
 try{
  const color=frameColor(b.permutation);
  const form=new Menu(player,tr('beaconAppearance')).text(tr('beaconAppearanceHint'));
  if(showFrame&&color!==undefined&&color!=='none')form.action('frame',tr('removeWhiteFrame'));
  const toggle=form.separate().toggle(tr('beaconSolar'),solar);
  const action=await form.action('uiSave').show();
  if(action==='back')return;
  const current=blockAt(d,p);
  if(token.invalid||bindings.get(k)!==id||id&&liveBox(player,id)!==c||
   !isWarningBeacon(lampType(current))||current.permutation.getState('ct:solar')!==solar)throw fail('stale');
  if(action==='frame'){
   if(frameColor(current.permutation)!==color)throw fail('stale');
   removeFrameItem(player,current);
  }else if(action==='uiSave'&&toggle.getData()!==solar)current.setPermutation(current.permutation.withState('ct:solar',toggle.getData()));
 }finally{edits.delete(token);}
}
function setLooseArrow(b,value){
 if(isBus(lampType(b))){
  setLocalLampEntry(busIdleArrow,BUS_IDLE_ARROW,key(b.dimension.id,loc(b)),value);
  rest(b);return;
 }
 const type=universalMotorType(lampType(b));
 if(type&&type!==lampType(b)){
  const bearing=b.permutation.getState('minecraft:cardinal_direction');
  const states={'minecraft:cardinal_direction':bearing,'ct:signal_direction':value};
  if(b.permutation.getState(COUNTDOWN_FITTED)===false)states[COUNTDOWN_FITTED]=false;
  const trim=frameColor(b.permutation);
  b.setPermutation(framed(BlockPermutation,type,states,trim));
 }else b.setPermutation(b.permutation.withState(type?'ct:signal_direction':'ct:bicycle_direction',value));
}
function applyArrow(l,value){
 if(isBus(l.type))l.busArrow=value;
 else if(bike(l))l.bicycleDirection=value;
 else {l.direction=value;delete l.inheritedPhase;}
}
function installFrameItem(player,{d,p,type},slot,frameItem){
 const mode=String(player.getGameMode?.()??'').toLowerCase();
 if(mode!=='creative'&&mode!=='survival')return;
 if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
 const target=blockAt(d,p),state=frameColor(target?.permutation),color=frameColors.get(frameItem);
 if(lampType(target)!==type||state===undefined||!acceptsFrame(type,color)){msg(player,tr('frameIncompatible'));return;}
 if(state!=='none'){msg(player,tr('frameAlreadyInstalled'));return;}
 const id=bindings.get(key(d,p));if(id&&!liveBox(player,id))throw fail('notOwner');
 const inv=player.getComponent('minecraft:inventory')?.container;
 const item=inv?.getItem(slot);
 if(player.selectedSlotIndex!==slot||item?.typeId!==frameItem||item.amount<1)return;
 const old=target.permutation;
 target.setPermutation(changeFrame(BlockPermutation,old,color));
 try{
  if(mode==='survival'){
   if(item.amount===1)inv.setItem(slot,undefined);
   else{const next=item.clone();next.amount--;inv.setItem(slot,next);}
  }
 }catch(err){target.setPermutation(old);throw err;}
 try{target.dimension.playSound('armor.equip_leather',target.location);}catch{}
 msg(player,tr('frameInstalled'));
}
function removeFrameItem(player,target){
 const mode=String(player.getGameMode?.()??'').toLowerCase();
 if(mode!=='creative'&&mode!=='survival')return;
 if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
 const item=frameItems[frameColor(target.permutation)];if(!item)return;
 const inv=player.getComponent('minecraft:inventory')?.container;
 if(!inv)throw fail('stale');
 const old=target.permutation;
 target.setPermutation(changeFrame(BlockPermutation,old,'none'));
 let drop;
 try{
  drop=inv.addItem(new ItemStack(item,1));
  if(drop)player.dimension.spawnItem(drop,player.location);
 }catch(err){target.setPermutation(old);throw err;}
 msg(player,tr(drop?'frameDropped':'frameReturned'));
}
function installSpeakerItem(player,{d,p,type},slot){
 const mode=String(player.getGameMode?.()??'').toLowerCase();
 if(mode!=='creative'&&mode!=='survival')return;
 if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
 const target=blockAt(d,p),k=key(d,p);
 if(lampType(target)!==type||!acceptsSpeaker(type)){msg(player,tr('speakerIncompatible'));return;}
 if(pedestrianSpeaker.has(k)){msg(player,tr('speakerAlreadyInstalled'));return;}
 const owner=bindings.get(k);if(owner&&!liveBox(player,owner))throw fail('notOwner');
 const inv=player.getComponent('minecraft:inventory')?.container,item=inv?.getItem(slot);
 if(player.selectedSlotIndex!==slot||item?.typeId!==SPEAKER_ITEM||item.amount<1)return;
 if(!pedestrianSpeaker.install(d,p,target))throw fail('stale');
 try{
  if(mode==='survival'){
   if(item.amount===1)inv.setItem(slot,undefined);
   else{const next=item.clone();next.amount--;inv.setItem(slot,next);}
  }
 }catch(err){pedestrianSpeaker.forget(k);throw err;}
 pedestrianSpeaker.update(k,target,readOptic(target,'ct:aspect')??'dark');
 try{target.dimension.playSound('armor.equip_leather',target.location);}catch{}
 msg(player,tr('speakerInstalled'));
}
function removeSpeakerItem(player,target){
 const mode=String(player.getGameMode?.()??'').toLowerCase();
 if(mode!=='creative'&&mode!=='survival')return;
 if(!traffic.canUse(player)){msg(player,tr('trafficDenied'));return;}
 const d=target.dimension.id,p=loc(target),k=key(d,p),owner=bindings.get(k);
 if(owner&&!liveBox(player,owner))throw fail('notOwner');
 if(!acceptsSpeaker(lampType(target))||!pedestrianSpeaker.has(k))throw fail('stale');
 const inv=player.getComponent('minecraft:inventory')?.container;if(!inv)throw fail('stale');
 if(!pedestrianSpeaker.forget(k))throw fail('stale');
 let drop;
 try{
  drop=inv.addItem(new ItemStack(SPEAKER_ITEM,1));
  if(drop)player.dimension.spawnItem(drop,player.location);
 }catch(err){
  if(pedestrianSpeaker.install(d,p,target))pedestrianSpeaker.update(k,target,readOptic(target,'ct:aspect')??'dark');
  throw err;
 }
 msg(player,tr(drop?'speakerDropped':'speakerReturned'));
}
function cabinetLampToggle(m,player,id,c,k,l,on=hasPower(k,l.type)) {
 if(trafficDoors.get(player.id)?.cabinetId!==id)return undefined;
 return m.toggle(tr('lampPower'),on);
}
function commitLampEdit(player,id,c,rev,k,l,power,edit,restart=false){
 const powerChanged=!!power&&power.getData()!==hasPower(k,l.type);
 if(powerChanged){
  if(trafficDoors.get(player.id)?.cabinetId!==id||!canOperateOpenCabinet(player,id)||
     liveBox(player,id)!==c||c.rev!==rev||bindings.get(k)!==id||!loaded(c.d,l.p,l.type))throw fail('stale');
  const on=power.getData(),before=hasPower(k,l.type);
  setLampPower(k,l.type,on);
  try{
   return change(id,c,rev,next=>{
    edit(next);
    if(on&&phaseCandidates(next).some(([key])=>key===k)&&next.phases.length<MAX_PHASES&&
       !next.phases.some(p=>p.lamps.includes(k))){
     // When re-enabled, a previously scheduled lamp resumes its original slots.
     // A newly enabled head can get its own conflict-free stage; don't overwrite manual timings.
     const generated=suggestPlan(activeCycle(next),readFaces(next)).phases.find(p=>p.lamps.includes(k));
     next.phases.push({...emptyPhase(),...(generated??{}),lamps:[k]});
    }
    if(restart||isSignal(l.type)&&!isLaneIndicator(l.type))next.start=now()+40;
   },false);
  }catch(e){if(boxes.get(id)===c)setLampPower(k,l.type,before);throw e;}
 }
 return change(id,c,rev,edit,restart);
}
async function lampFrameMenu(player,k,ref){
 if(isWarningBeacon(ref.type))return editBeaconAppearance(player,k,ref.d,ref.p,true);
 return directLamp(player,k,ref);
}
async function directLamp(player,k,ref){
 const {d,p,type}=ref,id=bindings.get(k),c=boxes.get(id),rev=c?.rev;
 if(id&&(!c||liveBox(player,id)!==c))throw fail('notOwner');
 const session=sessions.get(player.id);
 if(id&&session&&session.id!==id){msg(player,tr('wrongBox',coord(session.box.p)));return;}
 const b=blockAt(d,p);
 if(lampType(b)!==type)throw fail('stale');
 const l=c?.lamps[k]??placedLamp(d,p,type,b),current=b.permutation.getState('minecraft:cardinal_direction');
 const arrow=lampArrow(l),mounted=closeMount.isMounted(d,p);
 const fitted=b.permutation.getState(COUNTDOWN_FITTED),color=frameColor(b.permutation);
 const hasSpeaker=acceptsSpeaker(type)&&pedestrianSpeaker.has(k);
 const checked=(token)=>{
  const target=blockAt(d,p);
  if(token.invalid||lampType(target)!==type||bindings.get(k)!==id||
     target.permutation.getState('minecraft:cardinal_direction')!==current||
     (id&&(liveBox(player,id)!==c||rev!==c.rev))||
     (!id&&lampArrow(placedLamp(d,p,type,target))!==arrow))throw fail('stale');
  return target;
 };
 const token={k,player:player.id};edits.add(token);
 try{
  const menu=new Menu(player,compactLamp(l)).text(tr('location',coord(p)));
  if(c)menu.text(tr('lampHere',l.number,coord(c.p)));
  
  const direction=movementPicker(menu,l,arrow,c);
  if(isBus(l.type)&&c)menu.action('busOptions',tr('busSetup'));
  if(mounted)menu.text(tr('mountFrontOnly')).action('detach',tr('mountDetach'));
  if(color!==undefined&&color!=='none')menu.action('frame',tr('removeWhiteFrame'));
  if(hasSpeaker)menu.action('speaker',tr('removeSpeaker'));
  if(hasRemovableCounter(type)&&typeof fitted==='boolean')
   menu.action('digitHardware',tr(l.countdownRemoved?'restoreYellowCounter':'removeYellowCounter'));
  const action=await (isBus(l.type)&&!direction?menu.back():menu.action('uiSave')).show();
  if(action==='back')return;
  let target=checked(token);
  if(action==='busOptions'&&c&&isBus(l.type)){
   return await editLampOptions(player,id,c,k,l,rev,true);
  }
  if(action==='frame'){
   if(frameColor(target.permutation)!==color)throw fail('stale');
   removeFrameItem(player,target);return;
  }
  if(action==='speaker'){
   if(!acceptsSpeaker(lampType(target))||!pedestrianSpeaker.has(k))throw fail('stale');
   removeSpeakerItem(player,target);return;
  }
  if(action==='detach'){
   if(!await confirm(player,tr('mountDetach'),tr('mountDetachHint')))return;
   checked(token);
   if(!closeMount.detachMounted(d,p))throw fail('stale');
   return;
  }
  if(action==='digitHardware'){
   const removed=!l.countdownRemoved;
   if(!await confirm(player,tr(removed?'removeYellowCounter':'restoreYellowCounter'),tr(removed?'removeYellowCounterHint':'restoreYellowCounterHint')))return;
   target=checked(token);
   if(target.permutation.getState(COUNTDOWN_FITTED)!==fitted||fitted!==removed)throw fail('stale');
   if(c)change(id,c,rev,box=>{updateCounterHardware(box.lamps[k],removed);},false);
   else target.setPermutation(target.permutation.withState(COUNTDOWN_FITTED,!removed));
  }else if(action==='uiSave'){
   const value=direction?.();
   if(!arrow||!value||value===arrow)return;
   if(c)change(id,c,rev,box=>applyArrow(box.lamps[k],value));
   else setLooseArrow(target,value);
  }else return;
  const s=sessions.get(player.id);
  if(s?.items.has(k)){s.items.set(k,{d,number:s.items.get(k).number,...placedLamp(d,p,lampType(target))});s.arrows?.delete(k);}
  if(c){
   const next=boxes.get(id);
   if(s?.box===c){s.box=next;s.rev=next.rev;}
  }
 }finally{edits.delete(token);}
}
// Arrow selections stay in a local draft until this page is saved.
// With a pending linker selection, the same-box anchor leads into normal review.
function safeguardGroup(c,k,id,rev){
 const l=c.lamps[k];
 if(boxes.get(id)!==c||c.rev!==rev||!l||bindings.get(k)!==id||!loaded(c.d,l.p,l.type))throw fail('stale');
}
async function groupPrompt(player,id,k,session){
 const c=liveBox(player,id);
 if(!c)throw fail('notOwner');
 const rev=c.rev,side=facing(c,c.lamps[k]);
 const pending=session?.items;
 if(session)session.reviewed=false;
 try{
  const group=c.lamps[k].group;
  const rows=pending?[...pending].map(([key,l])=>[key,{...placedLamp(l.d,l.p,l.type),number:l.number}]):
   Object.entries(c.lamps).filter(([key,l])=>key===k||(group?l.group===group:!l.group&&side&&facing(c,l)===side));
  const editable=rows.filter(([,l])=>lampArrow(l)&&(!isBus(l.type)||pending||!busSources(c,l).length));
  if(!editable.length&&!pending)return directLamp(player,k,{d:c.d,...c.lamps[k]});
  const draft=new Map(session?.arrows);
  let page=0;
  while(true){
   const m=new Menu(player,tr('configureArrows')).text(tr(pending?'newSelection':'existingSelection',rows.length));
   const pages=Math.max(1,Math.ceil(editable.length/PAGE_SIZE));
   if(pages>1)m.text(tr('pageOf',page+1,pages));
   const picks=editable.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(([key,l])=>[
    key,lampArrow(l),m.select(isBus(l.type)?raw(compactLamp(l),' · ',tr('busIndependentDirection')):compactLamp(l),arrowDirs(l).map(v=>[v,tr('dir_'+v)]),draft.get(key)??lampArrow(l))
   ]);
   if(page)m.action('previousPage');
   if(page+1<pages)m.action('nextPage');
   if(pending)m.action('attachToGroup');
   const action=await m.action('done',tr(pending?'reviewArrows':'uiSave')).back().show();
   if(action==='back')return;
   for(const [key,original,pick] of picks){const value=pick();if(value===original)draft.delete(key);else draft.set(key,value);}
   if(action==='previousPage'){page--;continue;}
   if(action==='nextPage'){page++;continue;}
   if(action==='attachToGroup'){
    if(!await confirm(player,tr('attachToGroup'),tr('attachToGroupHint')))continue;
    safeguardGroup(c,k,id,rev);session.groupAnchor=k;
   }
   break;
  }
  if(liveBox(player,id)!==c||c.rev!==rev||bindings.get(k)!==id||!loaded(c.d,c.lamps[k].p,c.lamps[k].type))throw fail('stale');
  if(pending){
   session.arrows=draft;
   return await reviewLinks(player,session);
  }
  for(const key of draft.keys()){
   const l=c.lamps[key];
   if(bindings.get(key)!==id||!loaded(c.d,l.p,l.type)||!group&&facing(c,l)!==side)throw fail('stale');
  }
  if(draft.size)change(id,c,rev,b=>{for(const [key,v] of draft)applyArrow(b.lamps[key],v);});
 }finally{
  if(session&&!session.reviewed&&sessions.get(player.id)===session)endFlameSelection(player.id);
 }
}
async function offerTurns(player,id,c,changed){
 if(loaded(c.d,c.p,SMALL))return;
 const faces=readFaces(c),rev=c.rev,draft=suggestPlan(c,faces);
 const scheduled=new Set(draft.phases.flatMap(p=>p.lamps)),before=new Set(c.phases.flatMap(p=>p.lamps));
 const byFace=new Map();
 for(const row of draft.rows){
  if(!row.glyph||!row.face)continue;
  if(!byFace.has(row.face))byFace.set(row.face,[]);
  byFace.get(row.face).push(row);
 }
 const shouldOffer=[...byFace.values()].some(rows=>rows.some(r=>changed.has(r.id))&&
  rows.some(r=>r.movement==='straight')&&rows.some(r=>isTurn(c.lamps[r.id]))&&
  rows.some(r=>scheduled.has(r.id)&&!before.has(r.id)));
 if(!shouldOffer)return;
 msg(player,tr('turnDetected'));
 await editPlan(player,id,c,rev,'proposal',draft);
}
function beginLinks(player,id,c,remove,scope){
 sessions.set(player.id,{id,box:c,rev:c.rev,remove,scope,items:new Map()});
 msg(player,tr(remove?'removeMode':'addMode',coord(c.p)));
}
function toggleLamp(player,s,k,l){
 const {box:c,items,remove,id,scope}=s;
 if(items.has(k)){items.delete(k);s.arrows?.delete(k);}
 else{
  const current=bindings.get(k);
  if(!remove&&(!isLamp(l.type)||!canBind(blockAt(c.d,c.p)?.typeId,l.type))){msg(player,tr('smallHint'));return;}
  if(current&&current!==id){msg(player,tr('assigned'));return;}
  if(remove&&scope!==undefined&&(explicitGroup(c,k)??null)!==scope){msg(player,tr('outsideSelectedGroup'));return;}
  if(remove?!current:current){msg(player,tr(remove?'notHere':'alreadyHere',coord(c.p)));return;}
  if(c.d!==l.d||!within(c.p,l.p)){msg(player,tr('tooFar'));return;}
  if(!remove&&items.size+Object.keys(c.lamps).length>=MAX_LAMPS){msg(player,tr('selectLimit',MAX_LAMPS));return;}
  const number=remove?c.lamps[k].number:freeNumber([...Object.values(c.lamps),...items.values()]);
  items.set(k,{...l,...placedLamp(l.d,l.p,l.type),number});
 }
 msg(player,items.has(k)?tr(remove?'markedRemove':'markedAdd',items.get(k).number,items.size,coord(c.p)):tr('undoLight',items.size,coord(c.p)));
}
function scanSelection(s){
 if(s.remove)return null;
 const records=[], bound=[];
 for(const [k,l] of s.items){
  const b=blockAt(l.d,l.p);
  if(bindings.has(k)||l.d!==s.box.d||lampType(b)!==l.type)return null;
  const live=placedLamp(l.d,l.p,l.type,b);
  if(s.arrows?.has(k))applyArrow(live,s.arrows.get(k));
  records.push([k,live]);
 }
 for(const [k,l] of Object.entries(s.box.lamps)){
  const b=blockAt(s.box.d,l.p);
  if(bindings.get(k)!==s.id||lampType(b)!==l.type)continue;
  const live=placedLamp(s.box.d,l.p,l.type,b);
  bound.push([k,{...live,...l,mountFacing:live.mountFacing}]);
 }
 const traffic=rows=>rows.filter(([,l])=>!isLaneIndicator(l.type)&&!isWarningBeacon(l.type)&&l.type!==RAIL_CROSSING);
 const topology=recognizeAddition(traffic(records),traffic(bound));
 topology.unresolved=[...topology.unresolved,...records.filter(([,l])=>isLaneIndicator(l.type)||isWarningBeacon(l.type)||l.type===RAIL_CROSSING).map(([k])=>k)].sort();
 return {topology,records:new Map(records)};
}
function selectedTopologySummary(t){
 if(!t||t.kind==='partial'||!t.batches.length)return undefined;
 const details=t.approaches.map(a=>tr('smartApproach',tr('face_'+a.face),a.through.length,Object.values(a.turns).flat().length));
 return raw(tr(t.kind==='four'?'smartFour':'smartThree'),...details.flatMap(label=>[' | ',label]),
  ...(t.unresolved.length?[' | ',tr('smartUnassigned',t.unresolved.length)]:[]));
}
async function reviewLinks(player,s){
 s.reviewed=true;
 const {box:c,id,remove,items}=s;
 let keep=false,previewRecognized=false;
 try{
  while(true){
   const topology=scanSelection(s)?.topology, audit=selectedTopologySummary(topology);
   const actions=[['cancel',tr('cancel')]];
   if(items.size)actions.unshift(['commit',tr(remove?'commitRemove':'commitAdd',items.size)]);
   if(audit&&s.scope===undefined&&!s.groupAnchor)actions.unshift(['smartBind',topology.supplement?tr('smartAppend'):tr('smartBind',topology.approaches.length)]);
   const r=await choose(player,tr(remove?'removeTitle':'addTitle'),[...items].map(([k,l])=>[k,compactLamp(s.arrows?.has(k)?{...l,direction:s.arrows.get(k)}:l)]),
    {hint:tr('reviewHint',coord(c.p)),audit,actions,backLabel:'more'});
   if(r==='back'){keep=true;msg(player,tr(remove?'removeMode':'addMode',coord(c.p)));return;}
   if(r==='cancel')return;
   if(items.has(r)){items.delete(r);s.arrows?.delete(r);if(!items.size){keep=true;msg(player,tr(remove?'removeMode':'addMode',coord(c.p)));return;}
    continue;}
   if(r!=='commit'&&r!=='smartBind')return;
   if(sessions.get(player.id)!==s||s.invalid||liveBox(player,id)!==c||c.rev!==s.rev||
    (!remove&&Object.keys(c.lamps).length+items.size>MAX_LAMPS))throw fail('lostDraft');
   const cabinet=blockAt(c.d,c.p);
   if(!cabinetDoor.isOpen(cabinet))throw fail('cabinetOpenFirst');
   if(!remove&&[...items.values()].some(l=>!isLamp(l.type)||!canBind(cabinet.typeId,l.type)))throw fail('smallHint');
   const smart=r==='smartBind';
   const checked=audit?scanSelection(s):null;
   if(smart&&(!checked||JSON.stringify(checked.topology)!==JSON.stringify(topology)))throw fail('lostDraft');
   const next=JSON.parse(JSON.stringify(c));
   if(!remove&&s.groupAnchor)safeguardGroup(c,s.groupAnchor,id,s.rev);
   if(!remove&&s.scope!==undefined&&(!s.scope||!Object.keys(c.lamps).some(k=>explicitGroup(c,k)===s.scope)))throw fail('stale');
   const group=!remove?(s.scope??(s.groupAnchor?ensureGroup(next,s.groupAnchor):undefined)):undefined;
   for(const [k,l] of items){
    const verified=checked?.records.get(k), block=verified?null:blockAt(l.d,l.p);
    if(l.d!==c.d||!within(c.p,l.p)||(!verified&&lampType(block)!==l.type)||
     (remove?bindings.get(k)!==id||c.lamps[k]?.type!==l.type||s.scope!==undefined&&(explicitGroup(c,k)??null)!==s.scope:bindings.has(k)))throw fail('lostDraft');
    if(remove)detach(next,k,true);
    else {
     const lamp=verified??placedLamp(l.d,l.p,l.type,block);
     if(!verified&&s.arrows?.has(k))applyArrow(lamp,s.arrows.get(k));
     next.lamps[k]={...lamp,number:l.number,...(group?{group}:{})};
    }
   }
   if(smart){
    for(const {ids,group} of topology.batches){
     const batch=group??ensureGroup(next,ids[0]);
     for(const k of ids)next.lamps[k].group=batch;
    }
   }else if(!remove&&!group&&items.size){
    const batch=ensureGroup(next,items.keys().next().value);
    for(const k of items.keys())next.lamps[k].group=batch;
   }
   previewRecognized=Boolean(selectedTopologySummary(checked?.topology)&&(smart||checked.topology.supplement));
   next.rev++;if(remove&&[...items.values()].some(l=>!isWarningBeacon(l.type)&&!isRailSignal(l.type)))stopAndRestart(next);
   numberLamps(next);save(id,next);
   for(const [k,l] of items){
    if(remove){bindings.delete(k);reset(k,l.d,l.p);}
    else bindings.set(k,id);
   }
   refresh(next);msg(player,tr(remove?'removedDone':'addedDone',items.size));break;
  }
 }finally{if(!keep&&sessions.get(player.id)===s)endFlameSelection(player.id);}
 if(!remove){
  const current=boxes.get(id);
  if(previewRecognized){
   const draft=suggestPlan(current,readFaces(current));
   if(draft.phases.length)await editPlan(player,id,current,current.rev,'proposal',draft);
  }else await offerTurns(player,id,current,new Set(items.keys()));
 }
 await openBox(player,id);
}
// Use the existing Menu, choose() and editors, including their permission/door checks.
async function smallMenu(player,id,c,rev){
 const lamps=Object.entries(c.lamps);
 const legacy=lamps.filter(([,l])=>!cabinetDeviceKind(l.type));
 const m=new Menu(player,tr('smallTitle')).text(cabinetSummary(c,id));
 if(lamps.length<MAX_LAMPS)m.separate().action('addTitle');
 if(lamps.length)m.action('removeTitle');
 for(const kind of ['beacon','crossing','tram']){
  const count=lamps.filter(([,l])=>cabinetDeviceKind(l.type)===kind).length;
  if(!count)continue;
  m.section(tr('device_'+kind)).action(kind,tr('deviceEdit',count));
 }
 monitorButton(m);
 if(legacy.length){
  m.section(tr('smallLegacy')).text(tr('legacyHint',legacy.length));
 }
 const switches=cabinetSwitches(m,c,id,legacy.length>0);
 const k=await m.show();
 if(liveBox(player,id)!==c||c.rev!==rev||!loaded(c.d,c.p,SMALL))throw fail('stale');
 if(k==='monitorMenu')return monitorMenu(player,id,c,rev);
 if(k==='addTitle'||k==='removeTitle'){beginLinks(player,id,c,k==='removeTitle');return true;}
 if(k==='uiSave')saveCabinetSwitches(player,id,c,rev,switches);
 else{
  const rows=lamps.filter(([,l])=>cabinetDeviceKind(l.type)===k);
  const pick=await choose(player,tr('device_'+k),rows.map(([key,l])=>[key,raw(compactLamp(l),' · ',coord(l.p),' · ',lampSchedule(c,key,l))]));
  if(pick==='back')return;
  if(liveBox(player,id)!==c||c.rev!==rev||bindings.get(pick)!==id)throw fail('stale');
  await editLampOptions(player,id,c,pick,c.lamps[pick],rev);
 }
}
function waveHost(player,id,c,rev){
 if(liveBox(player,id)!==c||c.rev!==rev||!loaded(c.d,c.p,LARGE))throw fail('stale');
 if(player.dimension.id!==c.d||['x','y','z'].reduce((sum,k)=>sum+(player.location[k]-c.p[k]-.5)**2,0)>64**2)throw fail('trafficNoNearby');
 if(!canOperateOpenCabinet(player,id))throw fail('cabinetOpenFirst');
}
function waveSnapshot(player,c,k){
 const b=boxes.get(k);
 if(!b||b.d!==c.d||!within(c.p,b.p)||!traffic.canOpen(player,b.owner))return;
 const block=blockAt(b.d,b.p);
 if(![MEDIUM,LARGE].includes(block?.typeId))return;
 return {box:b,rev:b.rev,type:block.typeId,open:cabinetDoor.isOpen(block)};
}
function commitWave(player,id,c,rev,w,snapshots){
 waveHost(player,id,c,rev);
 // Disabling a route must work even if a former participant has unloaded.
 if(w){
  const result=validateWave(id,w,boxes,(k,b)=>{
   const snap=snapshots.get(k),live=waveSnapshot(player,c,k);
   if(!live)throw fail('trafficDenied');
   if(live.box!==snap?.box||live.rev!==snap.rev||live.type!==snap.type)throw fail('stale');
   if(!live.open)throw fail('waveDoors');
   const faces={};
   for(const [lamp,l] of Object.entries(b.lamps)){
    const block=blockAt(b.d,l.p);
    if(bindings.get(lamp)!==k||lampType(block)!==l.type)throw fail('waveUnavailable');
    faces[lamp]=block.permutation.getState('minecraft:cardinal_direction');
   }
   return {type:live.type,faces,ready:!(powerHold.get(k)>now())};
  },waves.claims);
  if(typeof result==='string')throw fail(result);
 }
 change(id,c,rev,next=>{if(w)next.wave=w;else delete next.wave;},false);
}
const waveNumber=value=>/^\d{1,4}$/.test(String(value).trim())?Number(value):NaN;
async function waveMenu(player,id,c,rev){
 waveHost(player,id,c,rev);
 const saved=validRoster(id,c.wave);
 const draft=saved?JSON.parse(JSON.stringify(c.wave)):{direction:'north',cycle:period(activeCycle(c)),nodes:[{id,type:LARGE,owner:c.owner,offset:0}]};
 const snapshots=new Map(draft.nodes.map(n=>[n.id,waveSnapshot(player,c,n.id)]));
 const list=draft.nodes;
 while(true){
  waveHost(player,id,c,rev);
  const m=new Menu(player,tr('waveTitle')).text(tr('waveHint'));
  if(c.wave)m.text(tr(waves.issue(id)??'waveActive')).separate().action('waveOff');
  m.section(tr('waveTiming'));
  const travel=m.select(tr('waveTravel'),sides.map(side=>[side,tr('travel_'+side)]),draft.direction);
  const cycle=asString(draft.cycle);
  m.field(tr('waveCycle',period(activeCycle(c))),cycle);
  m.section(tr('waveRoster',list.length)).text(tr('waveOrderHint'));
  for(const [i,n] of list.entries()){
   const b=snapshots.get(n.id)?.box;
   m.action(i,tr('waveRow',i+1,n.id===id?tr('waveSelf'):b?coord(b.p):tr('waveMissing'),n.offset));
  }
  if(list.length<MAX_JUNCTIONS)m.separate().action('waveAdd');
  if(list.length>1)m.action('waveSpread');
  const pick=await m.action('uiSave').back().show();
  waveHost(player,id,c,rev);
  if(pick==='back')return;
  if(pick==='waveOff'){
   if(await confirm(player,tr('waveOff'),tr('waveOffHint'))){commitWave(player,id,c,rev);return;}
   continue;
  }
  const value=waveNumber(cycle.getData());
  if(!value){msg(player,tr('waveInvalid'));continue;}
  draft.cycle=value;draft.direction=travel();
  if(pick==='uiSave'){
   try{commitWave(player,id,c,rev,draft,snapshots);msg(player,tr('waveSaved'));return;}
   catch(e){if(!e.localKey?.startsWith('wave'))throw e;msg(player,tr(e.localKey));}
  }else if(pick==='waveSpread'){
   list.forEach((n,i)=>n.offset=Math.floor(i*value/list.length));
  }else if(pick==='waveAdd'){
   const options=new Map();
   for(const k of boxes.keys()){
    if(snapshots.has(k)||waves.claims(k,id))continue;
    const option=waveSnapshot(player,c,k);
    if(option)options.set(k,option);
   }
   const rows=[...options].map(([k,s])=>[k,tr('waveCandidate',coord(s.box.p),period(activeCycle(s.box)),tr(s.open?'waveOpen':'waveClosed'))]);
   const k=await choose(player,tr('waveAdd'),rows,{hint:tr(rows.length?'waveDoors':'waveNoNearby')});
   if(k==='back')continue;
   const s=options.get(k);
   if(!s.open){msg(player,tr('waveDoors'));continue;}
   snapshots.set(k,s);
   list.push({id:k,type:s.type,owner:s.box.owner,offset:0});
  }else if(Number.isInteger(pick)){
   const n=list[pick],b=snapshots.get(n.id)?.box;
   const row=new Menu(player,tr('waveNode')).text(b?tr('waveLocal',coord(b.p),period(activeCycle(b))):tr('waveMissing')).separate();
   const offset=asString(n.offset);
   row.field(tr('waveOffset',value-1),offset);
   row.separate();
   if(b)row.action('wavePeerPreview');
   if(pick>0)row.action('waveUp');
   if(pick+1<list.length)row.action('waveDown');
   if(n.id!==id)row.action('waveRemove');
   const action=await row.action('uiApplyDraft').back().show();
   if(action==='back')continue;
   if(action==='wavePeerPreview'){
    const snap=snapshots.get(n.id);
    const guard=()=>{
     waveHost(player,id,c,rev);
     const live=waveSnapshot(player,c,n.id);
     if(!live||live.box!==snap?.box||live.rev!==snap.rev||live.type!==snap.type)throw fail('stale');
    };
    guard();
    await openJunctionPreview(player,n.id,b,snap.rev,guard);
    continue;
   }
   if(action==='waveRemove'){snapshots.delete(n.id);list.splice(pick,1);continue;}
   const delay=waveNumber(offset.getData());
   if(!(delay>=0&&delay<value)){msg(player,tr('waveInvalid'));continue;}
   n.offset=delay;
   const to=pick+(action==='waveUp'?-1:action==='waveDown'?1:0);
   list.splice(pick,1);list.splice(to,0,n);
  }
 }
}

async function openBox(player,id){
 try{
  while(true){
   const c=liveBox(player,id);if(!c)return;
   const cabinet=blockAt(c.d,c.p)?.typeId;
   if(cabinet===SMALL){if(await smallMenu(player,id,c,c.rev))return;continue;}
   const count=Object.keys(c.lamps).length,canPlan=phaseCandidates(c).some(([k,l])=>hasPower(k,l.type));
   const ready=withBusPriority(activeCycle(c)).phases.some(p=>p.lamps.length),rev=c.rev;
   const m=new Menu(player,tr('controller')).text(cabinetSummary(c,id));
   if(!count){
    m.action('addTitle');
   }else{
    if(!canPlan&&!ready&&!c.powerOff&&!c.flashYellow)m.text(tr('needSignals'));
    m.section(tr('groups')).action('manage',tr('manageCombined')).action('junctionPreview');
    if(Object.values(c.lamps).some(l=>isRailSignal(l.type)))m.action('railSettings');
   }
   monitorButton(m);
   if(cabinet===LARGE)m.separate().action('waveTitle');
   const switches=cabinetSwitches(m,c,id,count>0);
   if(Object.values(c.lamps).some(l=>l.type===DUAL))m.action('dualLane');
   const timer=system.runInterval(()=>{
    try{
     if(!m.form.isShowing())return;
     if(liveBox(player,id)!==c||c.rev!==rev){m.form.close();return;}
    }catch{}
   },10);
   let k;
   try{k=await m.show();}finally{system.clearRun(timer);}
   if(liveBox(player,id)!==c||c.rev!==rev)throw fail('stale');
   if(k==='monitorMenu'){if(await monitorMenu(player,id,c,rev))return;}
   else if(k==='waveTitle')await waveMenu(player,id,c,rev);
   else if(k==='addTitle'){beginLinks(player,id,c,false);return;}
   else if(k==='manage'){if(await lampShelf(player,id))return;}
   else if(k==='junctionPreview')await openJunctionPreview(player,id,c,rev);
   else if(k==='uiSave')saveCabinetSwitches(player,id,c,rev,switches);
   else if(k==='railSettings')await junctionRail(player,id,c,rev);
   else if(k==='dualLane'){const sel=await choose(player,tr('dualLane'),Object.entries(c.lamps).filter(([k,l])=>l.type===DUAL&&bindings.get(k)===id).map(([k,l])=>[k,faceLabel(c,l)]));if(sel!=='back'&&canOperateOpenCabinet(player,id)&&liveBox(player,id)===c&&c.rev===rev)await editDualLane(player,id,c,sel,c.lamps[sel],rev);}

  }
 }catch(e){if(e!==CLOSED)throw e;}
}
// The preview never calls change(), refresh(), or setPermutation().
async function openJunctionPreview(player,id,c,rev,guard=()=>{}){
 guard();
 const first=observed(c);
 const faces=first?.faces??readFaces(c);
 const lamps=Object.fromEntries(Object.entries(c.lamps).filter(([k])=>bindings.get(k)===id).map(([k,l])=>[k,{...l,mountFacing:faces[k]}]));
 if(!Object.keys(lamps).length)return;
 const model=activeCycle({...c,lamps});
 const rows=groupedPreviewRows(lamps,faces),steps=rehearsalSteps(model);
 const fromObserved=(frame)=>{
  const data={};
  for(const k of Object.keys(lamps))if(faces[k]&&faces[k]===frame.faces[k]&&frame.color[k])data[k]={aspect:frame.color[k],glyph:frame.previewGlyphs?.[k],dual:frame.previewDuals?.[k]};
  return data;
 };
 const previewSample=step=>{
  const tick=now(),values=sampleJunctionView(model,tick,step),laneWorldTick=readWorldTime();
  const holding=(powerHold.get(id)??0)>tick,laneState={...model,laneWorldTick,laneHold:holding,beaconTick:tick,beaconHold:holding};
  for(const [k,l] of Object.entries(model.lamps))if(isLaneIndicator(l.type)||isWarningBeacon(l.type)||isRailSignal(l.type)){if(l.type===DUAL){values[k]={aspect:"dark",dual:outputDual(l,hasPower(k,l.type)&&!c.powerOff,holding)};continue;} values[k]=display(laneState,{},k,l);values[k].aspect=previewAspect(l.type,values[k].aspect);}
  for(const k of Object.keys(lamps))if(!model.lamps[k])values[k]={aspect:'dark'};
  return values;
 };
 const fallback=first?undefined:previewSample();
 if(fallback)for(const k of Object.keys(fallback))if(!faces[k])delete fallback[k];
 let lastFrame=first,lastLive=first?fromObserved(first):fallback;
 const getLive=()=>{
  const fresh=observed(c);
  if(fresh&&fresh!==lastFrame){lastFrame=fresh;lastLive=fromObserved(fresh);}
  return lastLive??{};
 };
 let cursor=-1;
 while(true){
  guard();
  const current=liveBox(player,id);
  if(current!==c||current.rev!==rev)throw fail('stale');
  const step=steps[cursor],m=new Menu(player,tr('junctionPreview'));
  m.text(cabinetSummary(c,id));
  if(step)m.text(tr('previewStep',step.index,step.phase.busLead?tr('busLead'):stepName(c,step.phase),tr(step.segment),step.seconds));
  const initial=step?previewSample(step):getLive(),targets=[];
  if(step)for(const k of Object.keys(initial))if(!faces[k]||observed(c)&&observed(c).faces[k]!==faces[k])delete initial[k];
  const rowLabel=row=>tr(row.face==="unknown"?"previewUnknown":"previewFace_"+row.face);
  const rowMessage=(row,icons)=>row.kind==="accessory"?raw(rowLabel(row),"  ",compactLamp(lamps[row.slots[0]]),"  ",icons):raw(rowLabel(row),"  ",icons);
  function band(list,title){
   if(!list.length)return;
   m.section(tr(title));
   for(const row of list){
    const text=groupedPreviewText(row,lamps,initial),obs=new ObservableUIRawMessage(rowMessage(row,text));
    m.text(obs);targets.push({row,text,obs});
   }
  }
  band(rows.signals,"previewSignals");
  band(rows.accessories,"previewAccessories");
  m.separate().text(tr('previewLegend'));
  if(steps.length){
   if(step){
    if(cursor>0)m.action('previewPrevious');
    if(cursor+1<steps.length)m.action('previewNext');
    m.action('previewLive');
   }else m.action('previewRehearse');
  }else m.text(tr('previewNoPlan'));
  const timer=system.runInterval(()=>{
   if(!m.form.isShowing())return;
   try{
    guard();
    const latest=liveBox(player,id);
    if(latest!==c||latest.rev!==rev){m.form.close();return;}
    if(step)return;
    const fresh=getLive();
    for(const t of targets){const text=groupedPreviewText(t.row,lamps,fresh);if(text!==t.text){t.text=text;t.obs.setData(rowMessage(t.row,text));}}
   }catch{try{m.form.close();}catch{}}
  },10);
  let cmd;
  try{cmd=await m.back().show();}finally{system.clearRun(timer);}
  if(cmd==='back')return;
  if(cmd==='previewRehearse')cursor=0;
  else if(cmd==='previewPrevious')cursor=Math.max(0,cursor-1);
  else if(cmd==='previewNext')cursor=Math.min(steps.length-1,cursor+1);
  else if(cmd==='previewLive')cursor=-1;
 }
}
const junctionCountdownRows=(c,id)=>Object.entries(c.lamps).filter(([k,l])=>bindings.get(k)===id&&countdownSwitchState(l)!==null);
async function junctionRail(player,id,c,rev){
 const rows=Object.entries(c.lamps).filter(([k,l])=>bindings.get(k)===id&&isRailSignal(l.type));
 if(!rows.length)return;
 const pick=await choose(player,tr('railSettings'),rows.map(([k,l])=>[k,raw(compactLamp(l),' · ',lampSchedule(c,k,l))]));
 if(pick==='back')return;
 if(liveBox(player,id)!==c||c.rev!==rev||!c.lamps[pick]||bindings.get(pick)!==id)throw fail('stale');
 await editLampOptions(player,id,c,pick,c.lamps[pick],rev);
}
function cabinetSwitches(m,c,id,legacy){
 const lamps=Object.entries(c.lamps).filter(([k])=>bindings.get(k)===id);
 const beacons=lamps.filter(([,l])=>isWarningBeacon(l.type));
 const digits=legacy?junctionCountdownRows(c,id):[];
 const allOn=(rows,read)=>rows.length>0&&rows.every(([,l])=>read(l));
 const busAvailable=legacy&&lamps.some(([,l])=>isBus(l.type));
 const busSeconds=busAvailable?asString(c.busSeconds??5):null;
 m.separate();
 if(busSeconds)m.field(tr('busSeconds'),busSeconds);
 const run=legacy&&withBusPriority(activeCycle(c)).phases.length?m.toggle(tr('cycleEnabled'),!!c.running):null;
 const power=m.toggle(tr('masterPower'),!c.powerOff);
 const flash=legacy?m.toggle(tr('flashMode'),!!c.flashYellow):null;
 const bus=busAvailable?m.toggle(tr('busLead'),!!c.busPriority):null;
 const beaconInit=allOn(beacons,l=>l.beaconEnabled),digitInit=allOn(digits,countdownSwitchState);
 const countOn=(rows,read)=>rows.filter(([,l])=>read(l)).length;
 for(const [rows,read,label] of [[beacons,l=>l.beaconEnabled,'beaconEnabled'],[digits,countdownSwitchState,'allDigitsToggle']]){
  const n=countOn(rows,read);
  if(n>0&&n<rows.length)m.text(tr('switchMixed',tr(label),n,rows.length));
 }
 const warning=beacons.length?m.toggle(tr('beaconEnabled'),beaconInit):null;
 const readout=digits.length?m.toggle(tr('allDigitsToggle'),digitInit):null;
 m.action('uiSave');
 return {power,run,flash,bus,busSeconds,warning,readout,beacons,digits,beaconInit,digitInit};
}
function saveCabinetSwitches(player,id,c,rev,s){
 if(liveBox(player,id)!==c||c.rev!==rev||!canOperateOpenCabinet(player,id))throw fail('stale');
 const running=s.run?.getData(),runChanged=running!==undefined&&running!==!!c.running;
 const on=s.power.getData(),flash=s.flash?.getData(),bus=s.bus?.getData();
 const beacon=s.warning?.getData(),digits=s.readout?.getData();
 const powerChanged=on!==!c.powerOff,flashChanged=flash!==undefined&&flash!==!!c.flashYellow;
 const busSeconds=s.busSeconds?duration(s.busSeconds.getData(),1,60):undefined;
 if(busSeconds===null){msg(player,tr('invalid'));return;}
 const busTimingChanged=busSeconds!==undefined&&busSeconds!==(c.busSeconds??5);
 const busChanged=bus!==undefined&&bus!==!!c.busPriority;
 const bChanged=beacon!==undefined&&beacon!==s.beaconInit,dChanged=digits!==undefined&&digits!==s.digitInit;
 if(!(powerChanged||flashChanged||busChanged||busTimingChanged||bChanged||dChanged||runChanged))return;
 if([...s.digits,...s.beacons].some(([k])=>bindings.get(k)!==id))throw fail('stale');
 change(id,c,rev,b=>{
  b.powerOff=!on;
  if(runChanged)b.running=running;
  if(flashChanged)b.flashYellow=flash;
  if(busChanged)b.busPriority=bus;
  if(busTimingChanged)b.busSeconds=busSeconds;
  if(bChanged)for(const [k] of s.beacons){b.lamps[k].beaconEnabled=beacon;if(beacon)b.lamps[k].beaconOrigin=now();}
  if(dChanged)for(const [k] of s.digits)b.lamps[k].countdown=digits;
  if(powerChanged){if(on)powerHold.set(id,now()+100);else powerHold.delete(id);}
  if((on&&powerChanged)||(flashChanged&&!flash))b.start=now()+100;
  else if(busChanged||busTimingChanged||runChanged)b.start=now()+40;
 },false);
}
async function lampShelf(player,id){
 const cursor={};
 while(true){
  const c=liveBox(player,id);if(!c)return;
  const rev=c.rev,groups=new Map(),legacy='legacy';
  for(const row of Object.entries(c.lamps)){
   const g=explicitGroup(c,row[0]),scope=g?'group:'+g:legacy;
   if(!groups.has(scope))groups.set(scope,{g,lamps:[]});
   groups.get(scope).lamps.push(row);
  }
  const actions=[];
  const canPlan=phaseCandidates(c).some(([key,lamp])=>hasPower(key,lamp.type)), ready=withBusPriority(activeCycle(c)).phases.some(p=>p.lamps.length);
  if(canPlan)actions.push(['phases',tr(ready?'phases':'manual')]);
  if(Object.keys(c.lamps).length<MAX_LAMPS)actions.push(['add',tr('newGroup')]);
  if(Object.values(c.lamps).some(l=>isMotorSignal(l.type)))actions.push(['auto',tr('autoPlan')]);
  const title=g=>g?groupTitle(c,g):tr('ungroupedLamps');
  const k=await choose(player,tr('manageCombined'),[...groups].map(([key,v])=>[key,tr('faceCount',title(v.g),v.lamps.length)]),{actions,cursor});
  if(k==='back')return;
  if(c.rev!==rev||liveBox(player,id)!==c)throw fail('stale');
  if(k==='phases'){await editPlan(player,id,c,rev,'open');continue;}
  if(k==='auto'){await editPlan(player,id,c,rev,'auto');continue;}
  if(k==='add'){beginLinks(player,id,c,false);return true;}
  const group=groups.get(k);if(!group)continue;
  const inside={};
  while(liveBox(player,id)===c){
   const childActions=[['remove',tr('removeFromGroup')]];
   if(group.g&&Object.keys(c.lamps).length<MAX_LAMPS)childActions.unshift(['add',tr('addToSelectedGroup')]);
   const selected=await choose(player,title(group.g),group.lamps.map(([key,l])=>[key,raw(faceLabel(c,l),' \u00b7 ',lampSchedule(c,key,l))]),{cursor:inside,actions:childActions});
   if(selected==='back')break;
   if(liveBox(player,id)!==c||c.rev!==rev)throw fail('stale');
   if(selected==='add'||selected==='remove'){
    beginLinks(player,id,c,selected==='remove',group.g??null);return true;
   }
   if(!c.lamps[selected])throw fail('stale');
   await editLampOptions(player,id,c,selected,c.lamps[selected],rev);
  }
 }
}
function previewAspect(type,aspect){
 if(aspect==='yellow_flash_rows')return 'yellow';
 return isRailSignal(type)?aspect==='dark'?'dark':aspect==='transition'?'yellow':aspect==='stop'||aspect.startsWith('flash_')?'red':'green':aspect==='stop'?'red':aspect;
}
function lampSchedule(c,k,l){
 if(!hasPower(k,l.type))return tr('lampPoweredOff');
 if(l.type===RAIL_CROSSING)return tr(l.railActive?'railActive':'railReleased');
 if(l.type===TRAM_SIGNAL)return tr('tramMode_'+tramMode(l));
 if(isWarningBeacon(l.type))return tr('beaconState',tr(l.beaconEnabled?'uiEnabled':'uiDisabled'),tr('beaconMode_'+beaconMode(l)));
 if(isLaneIndicator(l.type))return laneMode(l)==='window'?tr('laneWindowRange',formatLaneTime(l.laneStart??360),formatLaneTime(l.laneEnd??1320)):tr('laneControlValue',tr('laneMode_'+laneMode(l)));
 if(isLedGuide(l.type))return tr(l.target?'lampDependency':'ledGuideNoTarget');
 if(isTimer(l.type))return tr('lampDependency');
 if(isBus(l.type)&&busSources(c,l).length)return tr('lampDependency');
 return tr(c.phases.some(p=>p.lamps.includes(k))?'lampScheduled':'lampUnscheduled');
}

async function noBoxCountdownMenu(player,ref){
 const m=new Menu(player,compactType(ref))
  .text(tr(isLedGuide(ref.type)?'ledGuideUnbound':'timerMenuUnbound'));
 await m.show();
}

function ledGuideFollowCandidates(c,k){
 const own=c.lamps[k];
 return Object.entries(c.lamps).filter(([id,v])=>id!==k&&bindings.get(id)===bindings.get(k)&&sameLiveFacing(c,own,v)&&['straight','right'].includes(getSignalDirection(v)));
}
async function editLedGuide(player,id,c,k,l,rev,fromLamp){
 let target=l.target,on=hasPower(k,l.type);
 const detached=()=>liveBox(player,id)!==c||c.rev!==rev||bindings.get(k)!==id||!loaded(c.d,l.p,l.type);
 for(;;){
  if(detached())throw fail('stale');
  const m=new Menu(player,tr('ledGuide')).text(tr('location',coord(l.p)));
  m.text(tr('ledGuideHint')).action('target',tr('uiPrimaryTarget',target?simpleLamp(c.lamps[target]):tr('ledGuideNoTarget')));
  m.action('unlink');
  const power=cabinetLampToggle(m,player,id,c,k,l,on);
  m.action('uiSave');if(!fromLamp)m.back(tr('back'),false);
  const cmd=await m.show();
  if(cmd==='back')return;
  if(detached())throw fail('stale');
  if(power)on=power.getData();
  if(cmd==='unlink'){
   if(await confirm(player,tr('unlink'),tr('unlinkHint',compactLamp(l)))){
    if(detached())throw fail('stale');
    change(id,c,rev,b=>detach(b,k,true),false);bindings.delete(k);reset(k,c.d,l.p);return;
   }continue;
  }
  if(cmd==='uiSave'){
   if(target&&target!==l.target&&!ledGuideFollowCandidates(c,k).some(([id])=>id===target))throw fail('stale');
   if(target===l.target&&(!power||on===hasPower(k,l.type)))return;
   commitLampEdit(player,id,c,rev,k,l,power,b=>{const s=b.lamps[k];if(target)s.target=target;else delete s.target;delete s.targetNext;},false);
   return;
  }
  if(cmd==='target'){
   const choices=ledGuideFollowCandidates(c,k);
   const picked=await choose(player,tr('ledGuideTarget'),choices.map(([id,v])=>[id,faceLabel(c,v)]),{actions:[['none',tr('none')]]});
   if(picked==='back')continue;
   if(detached()||(picked!=='none'&&!ledGuideFollowCandidates(c,k).some(([id])=>id===picked)))throw fail('stale');
   target=picked==='none'?undefined:picked;
  }
 }
}
async function editCountdownBoard(player,id,c,k,l,rev,fromLamp){
 const d={target:l.target,targetNext:l.targetNext};
 const initial=countdownSwitchState(l)===true;
 let enabled=initial,on=hasPower(k,l.type),power;
 const detached=()=>liveBox(player,id)!==c||c.rev!==rev||bindings.get(k)!==id||!loaded(c.d,l.p,l.type);
 for(;;){
  if(detached())throw fail('stale');
  const m=new Menu(player,compactType(l)).text(tr('location',coord(l.p)));
  m.section(tr('timerMenuFollow'));
  if(!d.target)m.text(tr('timerMenuAutoHint'));
  m.action('target',tr('uiPrimaryTarget',d.target?simpleLamp(c.lamps[d.target]):tr('timerMenuAuto')));
  if(d.target||d.targetNext)m.action('targetNext',tr('uiNextTarget',simpleLamp(c.lamps[d.targetNext])));
  m.section(tr('timerMenuBinding'));
  m.text(tr('timerMenuBox',coord(c.p))).action('unlink');
  m.separate();
  power=cabinetLampToggle(m,player,id,c,k,l,on);
  const digits=m.toggle(tr('uiCountdownToggle'),enabled);
  m.action('uiSave');
  if(!fromLamp)m.back(tr('back'),false);
  const cmd=await m.show();
  if(cmd==='back')return;
  enabled=digits.getData();
  if(detached())throw fail('stale');
  if(power)on=power.getData();
  if(cmd==='unlink'){
   if(await confirm(player,tr('unlink'),tr('unlinkHint',compactLamp(l)))){
    if(detached())throw fail('stale');
    change(id,c,rev,b=>detach(b,k,true),false);bindings.delete(k);reset(k,c.d,l.p);return;
   }
   continue;
  }
  if(cmd==='uiSave'){
   if(d.target&&(!c.lamps[d.target]||bindings.get(d.target)!==id))throw fail('stale');
   if(d.targetNext&&(bindings.get(d.targetNext)!==id||!validHandoff(c,d)))throw fail('stale');
   if(d.target&&d.target!==l.target&&!timerFollowCandidates(c,k,d,false).some(([id])=>id===d.target))throw fail('stale');
   if(d.targetNext&&d.targetNext!==l.targetNext&&!timerFollowCandidates(c,k,d,true).some(([id])=>id===d.targetNext))throw fail('stale');
   if(enabled===initial&&d.target===l.target&&d.targetNext===l.targetNext&&(!power||on===hasPower(k,l.type)))return;
   commitLampEdit(player,id,c,rev,k,l,power,b=>{
    const s=b.lamps[k];
    s.countdown=enabled;
    for(const f of ['target','targetNext']){if(d[f])s[f]=d[f];else delete s[f];}
   },false);
   return;
  }
  if(cmd!=='target'&&cmd!=='targetNext')continue;
  const follow=cmd==='targetNext',group=explicitGroup(c,d.target);
  if(follow&&!group&&!d.targetNext){msg(player,tr('groupMainFirst'));continue;}
  const rows=timerFollowCandidates(c,k,d,follow).filter(([key])=>bindings.get(key)===id);
  const picked=await choose(player,tr(follow?'pickNext':'pickMain'),rows.map(([key,v])=>[key,faceLabel(c,v)]),
   {hint:follow&&group?tr('onlySide',groupTitle(c,group)):undefined,actions:[['none',tr(follow?'none':'timerMenuAuto')]]});
  if(picked==='back')continue;
  if(detached())throw fail('stale');
  if(picked!=='none'&&!timerFollowCandidates(c,k,d,follow).some(([id])=>id===picked))throw fail('stale');
  d[cmd]=picked==='none'?undefined:picked;
  if(!follow&&d.targetNext&&(!d.target||!validHandoff(c,d))){
   delete d.targetNext;msg(player,tr('handoffCleared'));
  }
 }
}


function specialBusMenu(m,{d}){
 m.action('busSetup');
 return {};
}
function specialLaneMenu(m){
 m.text(tr('laneControlHint'));
 return {};
}
function specialBeaconMenu(m){

 return {};
}
function specialCrossingMenu(m,{railDraft}){
 m.text(tr('railHelp'));
 return {};
}
function specialTramMenu(m,{tramDraft}){
 m.text(tr('tramHelp'));
 return {};
}
function specialSignalPage(type){
 if(isBus(type))return specialBusMenu;
 if(isLaneIndicator(type))return specialLaneMenu;
 if(isWarningBeacon(type))return specialBeaconMenu;
 if(type===RAIL_CROSSING)return specialCrossingMenu;
 if(type===TRAM_SIGNAL)return specialTramMenu;
}

async function editDualLane(player,id,c,k,l,rev){
 const state=normalizeDual(l), face=facing(c,l), opposite={east:'west',west:'east',south:'north',north:'south'};
 const actual=blockAt(c.d,l.p);
 const title=tr('dualLane');
 const aName=raw(tr('dualFaceA'),' · ',tr(face?'face_'+face:'unknownFace'));
 const bName=raw(tr('dualFaceB'),' · ',tr(face?'face_'+opposite[face]:'unknownFace'));
 const phase=state.pending??(state.a==='green'?'a':state.b==='green'?'b':'closed');
 const m=new Menu(player,title).text(tr('location',coord(l.p))).text(aName).text(bName);
 const mode=m.select(tr('dualMode'),['independent','reversible'].map(x=>[x,tr('dualMode_'+x)]),state.mode);
 const choices=['red','green','off'].map(x=>[x,tr('dualState_'+x)]);
 const a=state.mode==='independent'?m.select(aName,choices,state.a):()=>state.a;
 const b=state.mode==='independent'?m.select(bName,choices,state.b):()=>state.b;
 const want=state.mode==='reversible'?m.select(tr('dualRequest'),[['closed',tr('dualBothRed')],['a',aName],['b',bName]],phase):()=> 'closed';
 m.text(raw(tr('dualCurrent'),': ',tr('dualState_'+state.a),' / ',tr('dualState_'+state.b)));
 m.text(tr('dualPreviewHint'));
 if(state.pending)m.text(tr('dualClearing')).action('dualConfirm');
 m.action('dualPreview').action('uiSave').action('unlink').back();
 const r=await m.show();
 if(r==='dualPreview'){
  const p=saveDual(l,mode(),mode()===state.mode?a():'red',mode()===state.mode?b():'red',mode()===state.mode?want():'closed');
  await new Menu(player,tr('dualPreview')).text(raw(aName,': ',tr('dualState_'+p.a))).text(raw(bName,': ',tr('dualState_'+p.b))).text(p.pending?tr('dualClearing'):tr('dualPreviewHint')).back().show();
  if(canOperateOpenCabinet(player,id)&&liveBox(player,id)===c&&c.rev===rev)return editDualLane(player,id,c,k,l,rev);
  return;
 }
 if(r!=='uiSave'&&r!=='dualConfirm'&&r!=='unlink')return;
 if(!canOperateOpenCabinet(player,id)||liveBox(player,id)!==c||c.rev!==rev||bindings.get(k)!==id||!loaded(c.d,l.p,DUAL)||face!==facing(c,l)||lampType(actual)!==DUAL)throw fail('stale');
 if(r==='unlink')return editSignalSettings(player,id,c,k,l,rev,()=>({}),false);
 const next=change(id,c,rev,s=>{
   const at=s.lamps[k];
   if(r==='dualConfirm'){if(!state.pending||!hasPower(k,l.type)||c.powerOff||readOptic(actual,'ct:lane_a')!=='red'||readOptic(actual,'ct:lane_b')!=='red')throw fail('stale');at.dual=confirmDual(at);}
   else at.dual=saveDual(at,mode(),mode()===state.mode?a():'red',mode()===state.mode?b():'red',mode()===state.mode?want():'closed');
 },false);
 if(r==='uiSave'||next.lamps[k].dual.pending)return editDualLane(player,id,next,k,next.lamps[k],next.rev);
}
async function editLampOptions(player,id,c,k,l,rev,fromLamp=false){
 if(l.type===DUAL){if(!fromLamp)return editDualLane(player,id,c,k,l,rev);return;}

 if(isLedGuide(l.type))return editLedGuide(player,id,c,k,l,rev,fromLamp);
 if(isTimer(l.type))return editCountdownBoard(player,id,c,k,l,rev,fromLamp);
 return editSignalSettings(player,id,c,k,l,rev,specialSignalPage(l.type),fromLamp);
}

async function editSignalSettings(player,id,c,k,l,rev,special,fromLamp){
 const d={direction:lampArrow(l),countdown:countdownSwitchState(l)===true,countdownRemoved:l.countdownRemoved===true,target:l.target,targetNext:l.targetNext,busFollow:{...l.busFollow}};
 const bus=isBus(l.type), timer=isTimer(l.type), inline=canShowCountdown(l.type), lane=isLaneIndicator(l.type), beacon=isWarningBeacon(l.type);
 const rail=l.type===RAIL_CROSSING,tram=l.type===TRAM_SIGNAL;
 let railDraft=!!l.railActive,tramDraft=tramMode(l);
 let beaconEnabled=!!l.beaconEnabled,beaconProfile=beaconMode(l);
 let laneDraft=laneMode(l),laneStart=l.laneStart??360,laneEnd=l.laneEnd??1320;
 const times=new Map(),indices=signalTimingIndices(c,k,l);
 const group=l.group&&c.groups?.[l.group];
 const originalAuto=group?.auto!==false;
 let auto=originalAuto,on=hasPower(k,l.type);
 while(true){
  const m=new Menu(player,compactLamp({...l,direction:d.direction,...(bike(l)?{bicycleDirection:d.direction}:{})})).text(tr('location',coord(l.p))).text(lampSchedule(c,k,l));
  if(times.size)m.text(tr('timingChanged'));
  let digit,beaconToggle,railToggle,autoToggle;
  if(special){
   ({beaconToggle,railToggle}=special(m,{d,laneDraft,laneStart,laneEnd,beaconEnabled,beaconProfile,railDraft,tramDraft}));
  }else{
   if(inline||hasRemovableCounter(l.type))m.section(tr('allDigitsSettings'));
   if(hasRemovableCounter(l.type)){
    if(d.countdownRemoved)m.text(tr('yellowCounterRemoved'));
    m.action('digitHardware',tr(d.countdownRemoved?'restoreYellowCounter':'removeYellowCounter'));
   }
  }
  const draftBox=bus&&group?{...c,lookup:undefined,groups:{...c.groups,[l.group]:{...group,auto}}}:c;
  const draftLamp=bus?{...l,busFollow:d.busFollow}:l;
  const pickDirection=movementPicker(m,draftLamp,d.direction,draftBox);
  const pickBeacon=beacon?m.select(tr('beaconModeTitle'),['standard','game'].map(v=>[v,tr('beaconMode_'+v)]),beaconProfile):null;
  const pickTram=tram?m.select(tr('tramMovement'),TRAM_MOVEMENTS.map(v=>[v,tr('tramMode_'+v)]),tramDraft):null;
  const pickLane=lane?m.select(tr('laneControl'),['closed','open','window'].map(v=>[v,tr('laneMode_'+v)]),laneDraft):null;
  const from=lane?asString(formatLaneTime(laneStart)):null,to=lane?asString(formatLaneTime(laneEnd)):null;
  if(lane){m.text(tr('laneWindowHint'));m.field(tr('laneWindowFrom'),from);m.field(tr('laneWindowUntil'),to);}
  if(!special||bus){
   if(indices.length||group)m.section(tr(bus?'specialBusTiming':'phases'));
   if(indices.length)m.action('signalTiming');
  }
  if(special)m.separate().text(tr('specialBoundBox',coord(c.p)));
  else m.separate();
  m.action('unlink').separate();
  const power=cabinetLampToggle(m,player,id,c,k,l,on);
  if((!special||bus)&&group)autoToggle=m.toggle(tr('groupAuto'),auto);
  if(inline&&!d.countdownRemoved)digit=m.toggle(tr('uiCountdownToggle'),d.countdown);
  if(beacon)beaconToggle=m.toggle(tr('beaconEnabled'),beaconEnabled);
  if(rail)railToggle=m.toggle(tr('railActive'),railDraft);
  m.action('uiSave');
  if(!fromLamp)m.back(tr('back'),false);
  const r=await m.show();
  if(r==='back')return;
  if(digit)d.countdown=digit.getData();
  if(beaconToggle)beaconEnabled=beaconToggle.getData();
  if(railToggle)railDraft=railToggle.getData();
  if(power)on=power.getData();
  if(autoToggle)auto=autoToggle.getData();
  if(pickDirection)d.direction=pickDirection();
  if(pickTram)tramDraft=pickTram();
  if(pickBeacon)beaconProfile=pickBeacon();
  if(pickLane){
   laneDraft=pickLane();
   if(r==='uiSave'&&laneDraft==='window'){
    const fromTime=parseLaneClock(from.getData()),toTime=parseLaneClock(to.getData());
    if(fromTime===null||toTime===null||fromTime===toTime){msg(player,tr('laneWindowInvalid'));continue;}
    laneStart=fromTime;laneEnd=toTime;
   }
  }
  if(r==='unlink'){
   if(await confirm(player,tr('unlink'),tr('unlinkHint',compactLamp(l)))){
    change(id,c,rev,b=>detach(b,k,true),!isWarningBeacon(l.type)&&!isRailSignal(l.type));bindings.delete(k);reset(k,c.d,l.p);return;
   }
  }else if(r==='digitHardware'){
   const removed=!d.countdownRemoved;
   if(hasRemovableCounter(l.type)&&await confirm(player,tr(removed?'removeYellowCounter':'restoreYellowCounter'),tr(removed?'removeYellowCounterHint':'restoreYellowCounterHint'))){
    d.countdownRemoved=removed;d.countdown=false;
   }
  }else if(r==='signalTiming'){
   const cursor={};
   while(true){
    const i=indices.length===1?indices[0]:await choose(player,tr('signalTiming'),indices.map(n=>[n,summary(c,{...c.phases[n],...times.get(n)},n)]),{cursor});
    if(i==='back')break;
    const p=c.phases[i];
    const value=await editTiming(player,times.get(i)??p,{title:'signalTiming',hint:tr('uiSharedTiming',shortPhase(p,i),p.lamps.length),save:'uiApplyDraft'});
    if(value){times.set(i,value);break;}
    if(indices.length===1)break;
   }
  }else if(r==='busSetup')await editBusDraft(player,c,k,d);
  else if(r==='target'||r==='targetNext'){
   const follow=r==='targetNext',group=explicitGroup(c,d.target);
   if(follow&&!group&&!d.targetNext){msg(player,tr('groupMainFirst'));continue;}
   const rows=timerFollowCandidates(c,k,d,follow);
   const picked=await choose(player,tr(follow?'pickNext':'pickMain'),rows.map(([id,l])=>[id,faceLabel(c,l)]),
    {hint:follow&&group?tr('onlySide',groupTitle(c,group)):undefined,actions:[['none',tr('none')]]});
   if(picked==='back')continue;
   d[r]=picked==='none'?undefined:picked;
   if(!follow&&d.target!==l.target&&d.targetNext&&!validHandoff(c,d)){
    delete d.targetNext;msg(player,tr('handoffCleared'));
   }
  }else if(r==='uiSave'){
   const wasLinked=bus&&busSources(c,l).length>0;
   const targetChanged=d.target!==l.target||d.targetNext!==l.targetNext;
   if(timer&&targetChanged&&d.targetNext&&!validHandoff(c,d))throw fail('stale');
   const busChanged=bus&&JSON.stringify(d.busFollow)!==JSON.stringify(l.busFollow??{});
   if(busChanged)for(const [dir,target] of Object.entries(d.busFollow)){
    if(target!==l.busFollow?.[dir]&&!busFollowCandidates(c,k,dir).some(([id])=>id===target))throw fail('stale');
   }
   const directionChanged=!!d.direction&&d.direction!==lampArrow(l);
   const laneChanged=lane&&(laneDraft!==laneMode(l)||laneDraft==='window'&&(laneStart!==l.laneStart||laneEnd!==l.laneEnd));
   const beaconChanged=beacon&&(beaconEnabled!==!!l.beaconEnabled||beaconProfile!==beaconMode(l));
   const railChanged=rail&&railDraft!==!!l.railActive,tramChanged=tram&&tramDraft!==tramMode(l);
   if((laneChanged||beaconChanged||railChanged||tramChanged)&&(bindings.get(k)!==id||!loaded(c.d,l.p,l.type)))throw fail('stale');
   if((!power||on===hasPower(k,l.type))&&!railChanged&&!tramChanged&&!laneChanged&&!beaconChanged&&!times.size&&auto===originalAuto&&!directionChanged&&!(inline&&(d.countdown!==Boolean(l.countdown)||d.countdownRemoved!==(l.countdownRemoved===true)))&&!busChanged&&!targetChanged)return;

   commitLampEdit(player,id,c,rev,k,l,power,b=>{
    const s=b.lamps[k];
    if(railChanged)s.railActive=railDraft;
    if(tramChanged){if(tramMode(s)!=='stop'&&!(now()-s.tramChangeTick>=0&&now()-s.tramChangeTick<100))s.tramChangeTick=now();s.tramMode=tramDraft;}
    if(hasRemovableCounter(s.type))updateCounterHardware(s,d.countdownRemoved);
    if(inline)s.countdown=!d.countdownRemoved&&d.countdown;
    if(beaconChanged){s.beaconEnabled=beaconEnabled;s.beaconMode=beaconProfile;if(beaconEnabled)s.beaconOrigin=now();}
    if(laneChanged){s.laneMode=laneDraft;if(laneDraft==='window'){s.laneStart=laneStart;s.laneEnd=laneEnd;}else{delete s.laneStart;delete s.laneEnd;}}
    if(group)b.groups[l.group].auto=auto;
    for(const [i,value] of times)Object.assign(b.phases[i],value);
    if(directionChanged){
     delete s.inheritedPhase;
     applyArrow(s,d.direction);
    }
    if(timer)for(const ref of ['target','targetNext']){if(d[ref])s[ref]=d[ref];else delete s[ref];}
    if(busChanged){
     s.busFollow=d.busFollow;
     if(!wasLinked&&Object.keys(d.busFollow).length)for(const p of b.phases)p.lamps=p.lamps.filter(x=>x!==k);
    }
   },!!times.size||busChanged||directionChanged||auto!==originalAuto);
   return;
  }
 }
}
async function editBusDraft(player,c,k,d){
 const keys={round:'busRound',straight:'busStraight',left:'busLeft',right:'dir_right',uturn:'dir_uturn'};
 while(true){
  const s=await choose(player,tr('busSetup'),DIRECTIONS.map(v=>[v,tr('uiBusRow',tr(keys[v]),d.busFollow[v]?tr('uiAssigned'):tr('unset'))]));
  if(s==='back')return;
  const available=busFollowCandidates(c,k,s);
  const picked=await choose(player,tr(keys[s]),available.map(([id,l])=>[id,compactLamp(l)]),{actions:[['none',tr('none')]]});
  if(picked==='none')delete d.busFollow[s];
  else if(picked!=='back'){if(!busFollowCandidates(c,k,s).some(([id])=>id===picked))throw fail('stale');d.busFollow[s]=picked;}
 }
}
const asString=s=>new ObservableString(String(s),writable);
// All timing editors use the same two fields. Values remain local until the
// parent form commits, including when returning from the yellow-only panel.
async function editTiming(player,p,{title='greenFor',hint,save,rename=false,memory}){
 let g=memory?.g??p.green,r=memory?.r??p.red,yellow=memory?.yellow??p.yellow,name=memory?.name??p.name??'';
 while(true){
  const m=new Menu(player,tr(title));
  if(hint)m.text(hint);
  m.separate();
  const greenInput=asString(g),redInput=asString(r),nameInput=asString(name);
  m.field(tr('timeGreen'),greenInput);
  m.field(tr('timeRed'),redInput);
  if(rename)m.field(tr('name'),nameInput);
  m.action('safety');
  const action=await m.action(save).back().show();
  g=greenInput.getData();r=redInput.getData();
  if(rename)name=String(nameInput.getData()).trim();
  if(memory)Object.assign(memory,{g,r,yellow,name});
  if(action==='back')return;
  if(action==='safety'){
   const extra=new Menu(player,tr('safety')),y=asString(yellow);
   extra.field(tr('timeYellow'),y);
   if(await extra.action('uiApplyDraft').back().show()==='back')continue;
   const value=duration(y.getData(),0,30);
   if(value===null)msg(player,tr('invalid'));
   else yellow=value;
   continue;
  }
  const green=duration(g,1,300),red=duration(r,1,30);
  if(green===null||red===null||rename&&(name.length>32||/[\u0000-\u001f§]/.test(name))){
   msg(player,tr('invalid'));continue;
  }
  return {green,red,yellow,...(rename?{name}:{})};
 }
}
function facing(c,l){
 const b=blockAt(c.d,l.p);
 // Both orientations use the same 0/-90/180/90 model rotations. Never read
 // the wall normal or an unloaded/stale position as a live lamp direction.
 const actual=lampType(b),kind=universalMotorType(l.type);
 const same=actual===l.type||kind&&kind===universalMotorType(actual);
 const live=same?b.permutation.getState('minecraft:cardinal_direction'):undefined;
 return sides.includes(live)?live:undefined;
}
function validHandoff(c,d){
 return d.target!==d.targetNext&&isTurn(c.lamps[d.targetNext])&&sameLampGroup(c,d.target,d.targetNext);
}
function groupTitle(c,g){
 const index=[...new Set(Object.keys(c.lamps).map(k=>explicitGroup(c,k)).filter(Boolean))].indexOf(g);
 return tr('groupScope',index+1);
}
function faceLabel(c,l){
 const dir=facing(c,l);
 return raw(compactLamp(l),' · ',tr(dir?'face_'+dir:'unknownFace'));
}
// Navigation stores the form's inputs and page, not just the current plan.
// Back pops one screen. X escapes through CLOSED. Only Save writes a cycle.
function phaseCandidates(c){
 return Object.entries(c.lamps).filter(([,l])=>isSignal(l.type)&&!isLaneIndicator(l.type)&&(!isBus(l.type)||!busSources(c,l).length));
}
function readFaces(c){
 return Object.fromEntries(Object.entries(c.lamps).map(([k,l])=>[k,facing(c,l)]));
}
function stepName(c,p){
 if(p.name)return text(shortName(p.name,8));
 const lights=p.lamps.map(k=>c.lamps[k]).filter(Boolean);
 if(lights.length===1)return compactLamp(lights[0]);
 if(lights.length===2)return tr('pair',lights[0].number,lights[1].number);
 if(lights.length)return tr('together',lights[0].number,lights.length);
 return tr('noLights');
}
function summary(c,p,i){
 const kinds=new Map();
 for(const key of p.lamps){
  const l=c.lamps[key];if(!l)continue;
  const kind=lampKind(l);const identity=JSON.stringify(kind);
  if(!kinds.has(identity))kinds.set(identity,kind);
 }
 const items=[...kinds.values()];
 return raw(shortPhase(p,i),' · ',...(items.length?items.flatMap((kind,j)=>j?['、',kind]:[kind]):[tr('noLights')]));
}
async function pickLights(player,c,state,candidates){
 const {selected}=state,pages=Math.ceil(candidates.length/PAGE_SIZE);
 while(true){
  const m=new Menu(player,tr('lampHeader')).text(tr('conflict'));
  if(pages>1)m.text(tr('pageOf',state.page+1,pages));
  m.separate();
  const toggles=candidates.slice(state.page*PAGE_SIZE,(state.page+1)*PAGE_SIZE).map(([k,l])=>{
   const checked=m.toggle(faceLabel(c,l),selected.has(k));
   return [k,checked];
  });
  if(state.page)m.action('previousPage');
  if(state.page+1<pages)m.action('nextPage');
  if(state.chainOption)m.action('faceOrder');
  const r=await m.action(state.replace?'uiApplyDraft':'nextTime').back().show();
  for(const [key,v] of toggles)if(v.getData())selected.add(key);else selected.delete(key);
  if(r==='back')return false;
  if(r==='faceOrder')return 'chain';
  if(r==='previousPage'){state.page--;continue;}
  if(r==='nextPage'){state.page++;continue;}
  if(selected.size)return true;
  msg(player,tr('needPhase'));
 }
}
async function editPlan(player,id,c,rev,entry,proposal){
 const faces=readFaces(c),candidates=phaseCandidates(c);
 if(!candidates.length){msg(player,tr('needSignals'));return;}
 const existing=c.phases.some(p=>p.lamps.length)?c.phases:[];
 const motors=candidates.filter(([k,l])=>faces[k]&&isMotorSignal(l.type));
 const rank=lamps=>Math.min(...lamps.map(([k])=>{const n=sides.indexOf(faces[k]);return n<0?sides.length:n;}));
 const groupChoices=groupedMotorLamps(c,candidates).filter(([,lamps])=>lamps.length>1).sort((a,b)=>rank(a[1])-rank(b[1]));
 const stack=[];
 const push=(kind,phases,extra={})=>{
  const parent=stack[stack.length-1];
  const state={kind,phases,page:0,...extra};
  if(kind==='time'){
   // Re-entering the same step after Back restores even unsaved text fields.
   const key=JSON.stringify([state.index,state.mode,state.step.lamps]);
   parent.inputs??=new Map();
   if(!parent.inputs.has(key))parent.inputs.set(key,{});
   state.inputs=parent.inputs.get(key);
  }
  stack.push(state);
 };
 const list=(phases,focus=phases.length-1,dirty=true)=>{
  if(phases.length>MAX_PHASES){msg(player,tr('phaseLimit'));return;}
  push('list',phases,{dirty,focus,page:dirty?Math.max(0,Math.floor(focus/PAGE_SIZE)):0});
 };
 const pick=(phases,index,selected=[],replace=false)=>push('pick',phases,{index,selected:new Set(selected),replace});
 const auto=()=>{
  const {phases:plan,notes}=suggestPlan(c,faces);
  if(!plan.length){msg(player,tr('manualHint'));return;}
  list(plan,plan.length-1);Object.assign(stack[stack.length-1],{page:0,notes,rebuilt:true});
 };
 const follow=(phases,index)=>{
  const current=phases[index];
  if(!current){pick(phases,index+1);return;}
  const groups=[...new Set(current.lamps.map(k=>explicitGroup(c,k)).filter(Boolean))];
  if(groups.length>1)push('side',phases,{index,groups});
  else push('turn',phases,{index,group:groups[0]});
 };
 const stepTime=(state,k)=>{
  const previous=state.phases.filter(p=>p.lamps.includes(k));
  const p=previous[0]??{...emptyPhase(),green:isTurn(c.lamps[k])?10:20};
  const step={...p,name:previous.length===1&&p.lamps.length===1?p.name:'',lamps:[k]};
  push('time',state.phases,{step,k,index:state.index,group:state.group,order:state.order,mode:state.kind,hint:faceLabel(c,c.lamps[k])});
 };
 if(entry==='proposal'){list(proposal.phases);Object.assign(stack[0],{page:0,notes:proposal.notes,rebuilt:true});}
 else if(entry==='auto')auto();
 else if(existing.length)list(existing,existing.length-1,false);
 else pick([],0);
 while(stack.length){
  if(liveBox(player,id)!==c||c.rev!==rev)throw fail('stale');
  const state=stack[stack.length-1],{kind,phases,index}=state;
  const p=phases[index];
  const menu=(title,rows,opts={})=>choose(player,tr(title),rows,{...opts,cursor:state});
  const rows=()=>phases.map((step,i)=>[i,summary(c,step,i)]);
  if(kind==='list'){
   const missing=candidates.filter(([k])=>!phases.some(step=>step.lamps.includes(k)));
   const actions=[];
   if(state.dirty)actions.push(['save',tr('applyPlan')]);
   if(missing.length)actions.push(['pending',tr('pendingCount',missing.length)]);
   if(phases.length<MAX_PHASES)actions.push(['add',tr('addPhase')]);
   if(!state.dirty&&motors.length)actions.push(groupChoices.length?['rebuild',tr('rebuild')]:['auto',tr('autoPlan')]);
   const basic=state.focus>=0&&state.focus!==phases.length-1?tr('focusTurn',state.focus+1):tr(state.dirty?'previewHint':'editHint');
   const counted=(...kinds)=>state.notes?.filter(n=>kinds.includes(n.kind)).length??0;
   const audit=state.notes?.length?raw(tr('autoPlanAudit',counted('bikePaired'),counted('isolated'),counted('orientation','limit','busOff')),' | ',tr('pedPlanAudit',counted('pedPaired')),...(counted('opposingStraight')?[' | ',tr('pairedPlanAudit',counted('opposingStraight'))]:[]),...(counted('opposingTurn')?[' | ',tr('pairedTurnAudit',counted('opposingTurn'))]:[])):null;
   const k=await menu(state.dirty?'preview':'phases',rows(),{hint:state.rebuilt?raw(basic,' | ',tr('autoFresh')):basic,audit,actions});
   if(k==='back')stack.pop();
   else if(k==='pending')push('missing',phases,{missing});
   else if(k==='add')follow(phases,state.focus);
   else if(k==='rebuild')push('build',phases);
   else if(k==='auto')auto();
   else if(k==='save'){
    if((missing.length||existing.length)&&!await confirm(player,tr('applyPlan'),missing.length?tr('confirmPlan',phases.length,missing.length):tr('saveSteps',phases.length)))continue;
    if(JSON.stringify(readFaces(c))!==JSON.stringify(faces)||phases.some(step=>step.lamps.some(key=>!c.lamps[key]||!loaded(c.d,c.lamps[key].p,c.lamps[key].type))))throw fail('stale');
    change(id,c,rev,b=>{b.phases=phases;});
    msg(player,tr('orderSaved',phases.length));return;
   }else push('detail',phases,{index:k});
  }else if(kind==='build'){
   const m=new Menu(player,tr('rebuild')).action('autoPlan');
   if(groupChoices.length)m.action('faceOrder');
   const k=await m.back().show();
   if(k==='back')stack.pop();
   else if(k==='autoPlan')auto();
   else push('face',phases);
  }else if(kind==='detail'){
   const m=new Menu(player,shortPhase(p,index)).text(tr('uiTimes',p.green,p.yellow,p.red));
   m.section(tr('manage'));
   const page=state.page,lights=p.lamps.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
   for(const key of lights)m.text(faceLabel(c,c.lamps[key]));
   if(page)m.action('previousPage');
   if((page+1)*PAGE_SIZE<p.lamps.length)m.action('nextPage');
   m.section(tr('phases')).action('editTime').action('lights');
   if(phases.length<MAX_PHASES||motors.some(([,l])=>isTurn(l)))m.action('afterThis');
   if(phases.length>1)m.action('order',tr('uiOrder',index+1));
   const k=await m.separate().action('deletePhase').back(tr('back'),false).show();
   if(k==='back')stack.pop();
   else if(k==='previousPage')state.page--;
   else if(k==='nextPage')state.page++;
   else if(k==='editTime')push('time',phases,{step:p,index,mode:'edit',hint:shortPhase(p,index)});
   else if(k==='lights')pick(phases,index,p.lamps,true);
   else if(k==='afterThis')follow(phases,index);
   else if(k==='order')push('move',phases,{index});
   else if(await confirm(player,tr('deletePhase'),tr('deleteHint',shortPhase(p,index)))){
    const next=phases.filter((_,i)=>i!==index);list(next,Math.min(index,next.length-1));
   }
  }else if(kind==='move'){
   const k=await menu('uiPhaseOrder',rows(),{hint:tr('moving',index+1)});
   if(k==='back'){stack.pop();continue;}
   const next=[...phases];next.splice(index,1);next.splice(k,0,p);list(next,k);
  }else if(kind==='missing'){
   const k=await menu('pendingTitle',state.missing.map(([key,l])=>[key,faceLabel(c,l)]),{});
   if(k==='back'){stack.pop();continue;}
   if(phases.length>=MAX_PHASES){msg(player,tr('phaseLimit'));continue;}
   let at=phases.length;
   if(isTurn(c.lamps[k])&&explicitGroup(c,k))for(let i=phases.length-1;i>=0;i--){
    if(phases[i].lamps.some(key=>sameLampGroup(c,key,k))){at=i+1;break;}
   }
   pick(phases,at,[k]);
  }else if(kind==='pick'){
   state.chainOption=!phases.length&&groupChoices.length>0;
   const picked=await pickLights(player,c,state,candidates);
   if(!picked){stack.pop();continue;}
   if(picked==='chain'){push('face',phases);continue;}
   const lamps=[...state.selected];
   if(state.replace){
    const next=[...phases];next[index]={...p,lamps};list(next,index);
   }else{
    const step={...emptyPhase(),lamps};
    if(lamps.every(key=>isTurn(c.lamps[key])))step.green=10;
    push('time',phases,{step,index,mode:'new',hint:tr('turnSize',index+1,lamps.length)});
   }
  }else if(kind==='time'){
   const value=await editTiming(player,state.step,{hint:state.hint,rename:state.mode==='edit',
    save:state.mode==='chain'?'queueLamp':'doneRound',memory:state.inputs});
   if(!value){stack.pop();continue;}
   state.step={...state.step,...value};
   if(state.mode==='chain')push('chain',phases,{order:[...state.order,state.step],group:state.group});
   else if(state.mode==='turn'){
    const next=insertGroupSequence(c,phases,[state.step],index,state.group);if(!next)throw fail('stale');list(next.phases,next.index);
   }else{
    const next=[...phases];next.splice(index,state.mode==='edit'?1:0,state.step);list(next,index);
   }
  }else if(kind==='face'){
   const group=await menu('whichSide',groupChoices.map(([v,lights])=>[v,tr('faceCount',groupTitle(c,v),lights.length)]),{});
   if(group==='back')stack.pop();else push('chain',phases,{order:[],group});
  }else if(kind==='chain'){
   const {group,order}=state;
   const choices=candidates.filter(([k,l])=>explicitGroup(c,k)===group&&isMotorSignal(l.type)&&!order.some(step=>step.lamps.includes(k)));
   const hint=order.length?tr('lastLamp',order.length,compactLamp(c.lamps[order[order.length-1].lamps[0]])):groupTitle(c,group);
   const k=await menu(order.length?'nextLamp':'firstLamp',choices.map(([key,l])=>[key,faceLabel(c,l)]),
    {hint,actions:order.length>=2?[['preview',tr('preview')]]:[]});
   if(k==='back')stack.pop();
   else if(k==='preview'){
    const next=insertGroupSequence(c,phases,order,undefined,group);if(!next)throw fail('stale');list(next.phases,next.index);
   }else stepTime(state,k);
  }else if(kind==='side'||kind==='turn'){
   const group=state.group;
   const options=kind==='turn'&&group?followingTurns(c,faces,p).filter(([k])=>explicitGroup(c,k)===group):[];
   const choices=kind==='side'?state.groups.map(v=>[v,groupTitle(c,v)]):options.map(([k,l])=>[k,faceLabel(c,l)]);
   const hint=kind==='turn'?(options.length?tr('onlySide',groupTitle(c,group)):tr('noSuccessors')):undefined;
   const k=await menu(kind==='side'?'whichSide':'nextLamp',choices,{hint,actions:[['custom',tr('otherLights')]]});
   if(k==='back')stack.pop();
   else if(k==='custom'){
    if(phases.length>=MAX_PHASES)msg(player,tr('phaseLimit'));else pick(phases,index+1);
   }else if(kind==='side')push('turn',phases,{index,group:k});
   else{
    if(phases.some(step=>step.lamps.includes(k))&&!await confirm(player,tr('moveLight'),faceLabel(c,c.lamps[k])))continue;
    stepTime(state,k);
   }
  }
 }
}

function trafficResult(p,result){
 const [k,...args]=result;
 if(k==='trafficSummary'){msg(p,tr(k,tr(args[0]),args[1]||tr('trafficEmpty')));return;}
 msg(p,tr(k,...args));
}
function sweepTrafficAccess(){
 for(const [id,{p,form,allow}] of trafficForms){
  if(allow())continue;
  try{form.close();}catch{}
 }
 for(const [id,{player,cabinetId}] of trafficDoors){
  const c=boxes.get(cabinetId);
  if(!c||!traffic.canOpen(player,c.owner)){doorSessions.get(id)?.();endFlameSelection(id);for(const e of edits)if(e.player===id)e.invalid=true;}
 }
}
function queueTrafficPanel(p){
 if(!p?.isSneaking)return;
 try{
  const opts={maxDistance:5.75,includePassableBlocks:true,includeLiquidBlocks:true};
  if(p.getBlockFromViewDirection(opts)?.block||p.getEntitiesFromViewDirection({maxDistance:opts.maxDistance}).length)return;
 }catch{return;}
 system.run(()=>{
  if(!ready||ui.has(p.id))return;
  if(!traffic.canUse(p)){msg(p,tr('trafficDenied'));return;}
  launchLamp(p,()=>trafficPanel(p));
 });
}
async function trafficPanel(player){
 while(traffic.canUse(player)){
  const menu=new Menu(player,tr('trafficPanel'));
  menu.text(tr(traffic.enabled?'trafficModeOn':'trafficModeOff')).section(tr('trafficControllers')).action('near',tr('trafficBrowse'));
  if(traffic.op(player)){
   menu.section(tr('trafficAdminSection')).action('toggle',tr(traffic.enabled?'trafficDisable':'trafficEnable'))
    .action('grant',tr('trafficGrant')).action('revoke',tr('trafficRevoke'));
  }
  const a=await menu.show();
  if(a==='near'){
   const {x,y,z}=player.location,d=player.dimension.id;
   const nearby=[...boxes.entries()].map(([k,c])=>[k,c,(c.p.x+.5-x)**2+(c.p.y+.5-y)**2+(c.p.z+.5-z)**2])
    .filter(([k,c,dist])=>c.d===d&&dist<=64**2&&liveBox(player,k)===c).sort((a,b)=>a[2]-b[2]).slice(0,45);
   if(!nearby.length){msg(player,tr('trafficNoNearby'));continue;}
   const id=await choose(player,tr('trafficControllers'),nearby.map(([id,c,dist])=>[id,tr('trafficAt',coord(c.p),Math.round(Math.sqrt(dist)))]));
   if(id==='back')continue;
   const c=liveBox(player,id);
   if(!c||c.d!==player.dimension.id)throw fail('trafficDenied');
   const p=player.location,d2=(p.x-c.p.x-.5)**2+(p.y-c.p.y-.5)**2+(p.z-c.p.z-.5)**2;
   if(d2>64**2)throw fail('trafficNoNearby');
   const block=blockAt(c.d,c.p);if(!block)return;
   if(!cabinetDoor.isOpen(block)){msg(player,tr('cabinetOpenFirst'));continue;}
   // Keep remote browsing and permissions; it does not operate the door.
   const pid=player.id;
   const done=()=>{if(doorSessions.get(pid)===done){doorSessions.delete(pid);trafficDoors.delete(pid);}};
   doorSessions.set(pid,done);trafficDoors.set(pid,{player,cabinetId:id});
   try{await openBox(player,id);}finally{done();}
   continue;
  }
  if(!traffic.op(player))throw fail('trafficOpOnly');
  if(a==='toggle'){
   const enabled=!traffic.enabled;
   if(!await confirm(player,tr(enabled?'trafficEnable':'trafficDisable'),tr(enabled?'trafficEnableHint':'trafficDisableHint')))continue;
   trafficResult(player,traffic.change(player,enabled?'on':'off'));continue;
  }
  if(a==='grant'){
   const existing=new Set(traffic.users().map(x=>x.id));
   const rows=traffic.online().filter(x=>!traffic.op(x)&&!existing.has(x.id)).sort((a,b)=>a.name.localeCompare(b.name));
   if(!rows.length){msg(player,tr('trafficOnlineOnly'));continue;}
   const id=await choose(player,tr('trafficGrant'),rows.map(x=>['user:'+x.id,x.name]));
   if(id==='back')continue;
   const picked=rows.find(x=>'user:'+x.id===id);
   if(picked&&await confirm(player,tr('trafficGrant'),tr('trafficAskGrant',picked.name)))trafficResult(player,traffic.change(player,'grant-id',picked.id));
  }
  if(a==='revoke'){
   const rows=traffic.users();
   if(!rows.length){msg(player,tr('trafficEmpty'));continue;}
   const id=await choose(player,tr('trafficRevoke'),rows.map(x=>['user:'+x.id,x.name]));
   if(id==='back')continue;
   const picked=rows.find(x=>'user:'+x.id===id);
   if(picked&&await confirm(player,tr('trafficRevoke'),tr('trafficAskRevoke',picked.name)))trafficResult(player,traffic.change(player,'revoke-id',picked.id));
  }
 }
}

