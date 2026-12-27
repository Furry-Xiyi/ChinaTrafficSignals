// Read-only view model for the DDUI intersection diagram.
import {display,frame,warningDisplay,withBusPriority,DIRECTIONS,getSignalDirection,isBus,signalKind,isLaneIndicator,isWarningBeacon,isRailSignal,isTimer,isLedGuide,ledGuideVisual} from './logic.js';

export const FACE_ORDER=['north','east','south','west','unknown'];
const sortBY=(keys,lamps,axis)=>keys.sort((a,b)=>{
 const p=lamps[a],q=lamps[b],d=axis==='x'?'z':'x';
 return p.p[axis]-q.p[axis]||p.p[d]-q.p[d]||q.p.y-p.p.y||(p.number??0)-(q.number??0)||(a<b?-1:a>b?1:0);
});
const chunks=(a,n)=>Array.from({length:Math.ceil(a.length/n)},(_,j)=>a.slice(j*n,(j+1)*n));
const center=(ids)=>ids.length===1?{kind:'single',slots:[ids[0],null,null,null]}:ids.length===2?{kind:'center',slots:[null,...ids,null]}:ids.length===3?{kind:'triple',slots:[...ids,null]}:{kind:'center',slots:ids};
const pair=(ls,rs)=>[ls[0]??null,ls[1]??null,rs.length===2?rs[0]:null,rs.at(-1)??null];
export function junctionRows(lamps,faces){
 const dirs=Object.fromEntries(FACE_ORDER.map(f=>[f,[]]));
 for(const id of Object.keys(lamps))dirs[FACE_ORDER.includes(faces[id])?faces[id]:'unknown'].push(id);
 for(const [face,ids] of Object.entries(dirs))sortBY(ids,lamps,face==='east'||face==='west'?'z':'x');
 const west=chunks(dirs.west,2),east=chunks(dirs.east,2);
 return {
  dirs,
  north:chunks(dirs.north,4).map(center),
  middle:Array.from({length:Math.max(west.length,east.length)},(_,i)=>({kind:'flank',slots:pair(west[i]??[],east[i]??[])})),
  south:chunks(dirs.south,4).map(center),
  unknown:chunks(dirs.unknown,4).map(center)
 };
}
export function rehearsalSteps(c){
 const timed=withBusPriority(c),phases=timed.phases;
 if(!phases.some(p=>p.lamps.length))return [];
 return phases.flatMap((phase,i)=>['green','yellow','red']
  .filter(segment=>Number(phase[segment])>0)
  .map(segment=>({phase,index:i+1,segment,seconds:phase[segment]})));
}
export function sampleJunctionView(c,t,step=null,restoring=false){
 const timed=withBusPriority(c),phase=step?timed.phases[step.index-1]:null;
 // Manual simulation deliberately ignores cabinet power/flash/running modes.
 // A readable instant inside on-pulse is used, even for a one-second green.
 const f=step?{phase,segment:step.segment,elapsed:10}:frame(timed,t);
 return Object.fromEntries(Object.entries(timed.lamps).map(([id,l])=>[
  id,(()=>{const active=step?{...timed,powerOff:false}:timed;const shown=display(active,f,id,l);if(!step&&c.flashYellow&&!c.powerOff&&!restoring)return isLedGuide(l.type)?{...shown,aspect:shown.glyph&&t%20<10?'yellow':'dark'}:warningDisplay(l,t);return ledGuideVisual(active,f,id,shown);})()
 ]));
}
const KIND=new Set(DIRECTIONS);
export const PREVIEW_GLYPHS=Object.freeze({straight:'↑',left:'←',right:'→',uturn:'掉',round:'●'});
const COLORS={red:'§c',yellow:'§e',green:'§a',dark:'§7'};
export function previewIcon(lamp,value){
 const bus=isBus(lamp?.type);
 const kind=signalKind(lamp?.type);
 const direction=bus?(value?.glyph??lamp?.busArrow):getSignalDirection(lamp)??(kind==='ct:bicycle'?(lamp?.bicycleDirection??'round'):value?.glyph);
 const rawAspect=value?.aspect,aspect=rawAspect==='stop'?'red':rawAspect;
 return {kind:KIND.has(direction)?direction:'round',aspect:Object.hasOwn(COLORS,aspect)?aspect:'dark',bus};
}
export function previewRowText(row,lamps,values){
 const half=' ',full='　';
 const cell=id=>{
  if(id==null)return full+half;
  const icon=previewIcon(lamps[id],values[id]);
  return COLORS[icon.aspect]+PREVIEW_GLYPHS[icon.kind]+'§r'+(icon.bus?'§e■§r':half);
 };
 const a=row.slots.map(cell);
 if(row.kind==='single')return full+full+a[0];
 if(row.kind==='triple')return full+a.slice(0,3).join(full);
 return row.kind==='flank'?a.slice(0,2).join(half)+full+full+a.slice(2).join(half):a.join(half);
}


// Use semantic rows instead of whitespace-based cross drawings: DDUI uses a
// proportional font, so space-padded east/west columns shift with glyph width.
export function groupedPreviewRows(lamps,faces){
 const ordinary={},extra={};
 for(const [id,l] of Object.entries(lamps)){
  const special=isLaneIndicator(l.type)||isWarningBeacon(l.type)||isRailSignal(l.type)||isTimer(l.type);
  (special?extra:ordinary)[id]=l;
 }
 function rowsFor(group,accessory){
  const {dirs}=junctionRows(group,faces);
  return FACE_ORDER.flatMap(face=>accessory?dirs[face].map(id=>({face,kind:"accessory",slots:[id]})):chunks(dirs[face],4).map(ids=>({face,kind:"direction",slots:ids})));
 }
 return {signals:rowsFor(ordinary,false),accessories:rowsFor(extra,true)};
}
export function groupedPreviewText(row,lamps,values){
 const cell=id=>{
  const lamp=lamps[id],v=values[id]??{}, aspect=v.aspect;
  const colored=(a,g)=>(COLORS[a]??COLORS.dark)+g+"§r";
  if(lamp.type==="ct:lane_double"){
   const sides=v.dual??["off","off"];
   return sides.map(a=>colored(a==="off"?"dark":a,a==="green"?"↑":a==="red"?"×":"●")).join("  ");
  }
  if(isLaneIndicator(lamp.type))return colored(aspect,aspect==="green"?"↑":aspect==="red"?"×":"●");
  if(isWarningBeacon(lamp.type))return colored(aspect,aspect==="red"?"■":"●");
  if(isRailSignal(lamp.type))return colored(aspect,aspect==="green"?"↑":aspect==="red"?"×":"●");
  const icon=previewIcon(lamp,v);
  return colored(icon.aspect,PREVIEW_GLYPHS[icon.kind])+(icon.bus?"§eᵇ§r":"");
 };
 return row.slots.map(cell).join("  ");
}
