import {readShape,updateShape,shape,setBus,busSymbol} from './shapes.js';
import {deferMount} from './defer.js';
export const FIT='ct:arm_back_fit';
const FACE='minecraft:cardinal_direction';
const dirs={north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]};
const state=(b,k)=>readShape(b?.permutation,k);
const at=(b,dx,dz)=>b.dimension.getBlock({x:b.x+dx,y:b.y,z:b.z+dz});
export function armBackFit(rod,face){
 const kind=state(rod,'ct:arm_taper');
 if(!kind||kind==='none'||!dirs[face])return 'normal';
 const mask=state(rod,'ct:pole_links')??0,axis=dirs[face][0]?5:10;
 if(!(mask&axis)||(mask&~axis))return 'normal';
 return kind==='thin'?'tip':kind.startsWith('start_')?'start':(kind.startsWith('step_')||kind.startsWith('neck_'))?'mid':'normal';
}
function rear(block,face){
 const v=dirs[face];return v?at(block,-v[0],-v[1]):undefined;
}
export function fitArmLamp(block,p=block?.permutation){
 try{
  const old=p?.getState(FIT);if(old===undefined)return p;
  const face=p.getState(FACE),r=rear(block,face);
  if(!r)return p;
  const profile=state(r,'ct:pole_profile');
  const upright=r&&['ct:pole','ct:pole_base','ct:pole_cap','ct:pole_slope_foot'].includes(r.typeId)&&profile!=null&&profile!=='arm';
  let fit=upright&&block.typeId!=='ct:close_mount'?'upright':armBackFit(r,face);
  if(["ct:countdown", "ct:countdown_single", "ct:lane_indicator", "ct:rail_crossing", "ct:trim_lane_indicator", "ct:trim_rail_crossing", "ct:trim_warning_beacon", "ct:warning_beacon"].includes(block.typeId)&&fit!=='upright')fit='normal';
  return fit!==old?p.withState(FIT,fit):p;
 }catch{return p;}
}
export function refreshLampArm(block){
 try{const p=block?.permutation,q=fitArmLamp(block,p);if(q&&q!==p)block.setPermutation(q);}catch{}
}
export function armLampComponent(){
 return {onPlace:({block})=>deferMount(block),onNeighborChanged:({block})=>deferMount(block),
 onNamedTick(e){if(e.name==='xy_city_refresh'&&e.isMine())refreshLampArm(e.block);}};
}
export function refreshArmHeads(rod){
 for(const [dx,dz] of Object.values(dirs)){
  try{refreshLampArm(at(rod,dx,dz));}catch{}
 }
}

