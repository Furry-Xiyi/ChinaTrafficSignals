import {readShape,updateShape,shape,setBus,busSymbol} from './shapes.js';
const P='minecraft:cardinal_direction', SIDE='ct:monitor_attachment', M='ct:monitor_mount_type';
const beamKits=new Set(["ct:fill_single_camera", "ct:fill_dual_camera", "ct:fill_single_camera_ir", "ct:fill_dual_camera_ir"]);
export const MONITOR_DEVICE_IDS=Object.freeze(['ct:capture_camera','ct:ptz_dome','ct:camera_fill_light','ct:dual_capture_camera','ct:traffic_flow_radar','ct:camera_ir_illuminator',...beamKits]);
const known=new Set(MONITOR_DEVICE_IDS), poles=new Set(['ct:pole','ct:pole_base','ct:pole_cap','ct:pole_slope_foot','ct:arm','ct:arm_end','ct:arm_joint']);
const rear={north:[0,0,1],south:[0,0,-1],east:[-1,0,0],west:[1,0,0]};
const armFallback=new Set(['ct:arm','ct:arm_end','ct:arm_joint']);
const st=(p,k)=>readShape(p,k);
function pick(block,x,y,z){try{return block.offset({x,y,z});}catch{return undefined;}}
function type(b){return b?.typeId;}
function isBeam(b){const profile=st(b?.permutation,'ct:pole_profile');return poles.has(type(b))&&(profile==='arm'||(profile==null&&armFallback.has(type(b))));}
function wall(b){try{return !!b&&!known.has(type(b))&&(typeof b.isSolid==='boolean'?b.isSolid:!b.isAir&&!b.isLiquid&&b.typeId!=='minecraft:air');}catch{return false;}}
export function monitorMount(block,p) {
 const d=st(p,P)??'north';const attach=st(p,SIDE)??'side';
 const v=rear[d]??rear.north;
 const back=pick(block,...v), over=pick(block,0,1,0), under=pick(block,0,-1,0);
 const existing=st(p,M);
 function horizontal(){
  if(!back)return undefined;
  if(poles.has(type(back)))return isBeam(back)?'cross_front':'pole_front';
  return wall(back)?'wall':undefined;
 }
 if(attach==='ceiling'&&isBeam(over))return 'cross_bottom';
 if(attach==='floor'&&isBeam(under))return 'cross_top';
 if(attach!=='side'&&(attach==='ceiling'?!over:!under))return existing??'stand';
 if(attach==='side'&&!back)return existing??'stand';
 const front=horizontal();
 if(front)return front;
 if(isBeam(over))return 'cross_bottom';
 if(isBeam(under))return 'cross_top';
 return 'stand';
}
// For an upper/lower mount there is no horizontal clicked face.
 // Choose the near crossarm side rather than pointing a lens along a straight beam.
 const vx={east:1,west:-1,north:0,south:0},vz={north:-1,south:1,east:0,west:0};
 function crossFacing(block,beam,p,player) {
  const fallback=st(p,P)??'north', l=st(beam?.permutation,'ct:pole_links');
  if(!Number.isInteger(l))return fallback;
  const x=(l&10)!==0,z=(l&5)!==0;
  if(x===z)return fallback;
  let offset;
  try{
   const u=player?.location,b=block.location;
   if(u&&b)offset=x?u.z-b.z-.5:u.x-b.x-.5;
   if(!Number.isFinite(offset)||Math.abs(offset)<.125){
    const v=player?.getViewDirection?.();
    const a=x?v?.z:v?.x;offset=Number.isFinite(a)?-a:0;
   }
  }catch{}
  if(Math.abs(offset??0)<.001)offset=x?vz[fallback]:vx[fallback];
  return x?(offset>0?'south':'north'):(offset<0?'west':'east');
 }
 export function monitorPlacement(block,p,face,player) {
 face=String(face??'').toLowerCase();
 if(Object.hasOwn(rear,face)){p=p.withState(P,face);p=p.withState(SIDE,'side');}
 else if(face==='up'||face==='down'){
  const up=face==='up';
  p=p.withState(SIDE,up?'floor':'ceiling');
  const belowOrAbove=pick(block,0,up?-1:1,0);
  if(isBeam(belowOrAbove))p=p.withState(P,crossFacing(block,belowOrAbove,p,player));
 }
 const mode=monitorMount(block,p);
 return mode===st(p,M)?p:p.withState(M,mode);
}
export function refreshMonitorMount(block) {
 try{
  if(!known.has(type(block)))return;
  const p=block.permutation,m=monitorMount(block,p);
  if(beamKits.has(type(block))&&!m.startsWith('cross_'))return;
  if(m!==st(p,M))block.setPermutation(p.withState(M,m));
 }catch{}
}
export function registerMonitorMount(registry,system) {
 const pending=new Set();
 const refresh=b=>{
  try{
   const d=b.dimension, p=b.location, k=d.id+'|'+p.x+','+p.y+','+p.z;
   if(pending.has(k))return;
   pending.add(k);
   system.run(()=>{pending.delete(k);try{refreshMonitorMount(d.getBlock(p));}catch{}});
  }catch{}
 };
 registry.registerCustomComponent('ct:adaptive_monitor_mount',{
  beforeOnPlayerPlace(e){
   if(e.cancel)return;
   const p=e.permutationToPlace;
   if(beamKits.has(p.type.id)){
    const face=String(e.face??'').toLowerCase();
    const back=rear[face]??[0,face==='up'?-1:1,0];
    const beam=pick(e.block,...back);
    if(!isBeam(beam)){e.cancel=true;return;}
    if(rear[face]){
     const links=st(beam.permutation,'ct:pole_links');
     if(links&&!(links&(back[0]?5:10))){e.cancel=true;return;}
    }
   }
   e.permutationToPlace=monitorPlacement(e.block,p,e.face,e.player);
  },
  onPlace({block}){refresh(block);},onNeighborChanged(e){try{const rows=e.getChanges?.();if(rows&&!rows.some(c=>{const a=c.previousPermutation,b=c.blockPermutation;return a?.type?.id!==b?.type?.id||['ct:pole_profile','ct:pole_links'].some(k=>st(a,k)!==st(b,k));}))return;}catch{}refresh(e.block);},onTick({block}){refreshMonitorMount(block);}
 });
}
