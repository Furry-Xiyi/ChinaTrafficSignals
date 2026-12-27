import {readShape,updateShape,shape,setBus,busSymbol} from './shapes.js';

import {asphaltProfile,seatDepth} from './slope-kit/mount.js';
import {decodeWalk} from './walk-slope/slope-styles.js';
import {immutableProfileMemo,profileID} from './slope-kit/cache.js';
export const SEAT='ct:slope_seat', POLE='ct:pole', FOOT='ct:pole_slope_foot';
export const CABINET='ct:controller';
// Vanilla Bedrock flattened ids and legacy slab families use different half states.
// Doubles carry a vertical-half state too, but always occupy the full block.
const slabId=/^minecraft:(?:[a-z0-9_]+_)?slab[2-4]?$/;
export function slabProfile(b){
 const id=b?.typeId??'';
 if(!slabId.test(id)||/(?:^|[:_])double_/.test(id))return;
 const state=b.permutation;
 const half=state?.getState('minecraft:vertical_half')??state?.getState('vertical_half');
 if(half==='top'||half==='bottom')return {layers:half==='top'?8:4,direction:0,steps:0};
 const top=state?.getState('top_slot_bit')??state?.getState('minecraft:top_slot_bit');
 if(top===true||top===false||top===0||top===1)return {layers:top?8:4,direction:0,steps:0};
}
function decodeGroundProfile(b){
 const w=decodeWalk(b);if(!w)return asphaltProfile(b)??slabProfile(b);
 const {dir=0,rise=0,mask=0,span=0,segment=0}=w.grade;
 return {layers:w.layer,direction:dir,steps:rise,span,segment,mask};
}
export const groundProfile=immutableProfileMemo(decodeGroundProfile,profileID);
const corners=(x,z)=>[[.5-x,.5-z],[.5+x,.5-z],[.5-x,.5+z],[.5+x,.5+z]];
const polePt=corners(.234375,.234375);
export function fitCabinet(b,p){
 if(![CABINET,LARGE_CABINET].includes(p?.type?.id))return p;
 const current=p.getState(SEAT);if(!Number.isInteger(current))return p;
 let support;
 try{support=b.below();}catch{return p;}
 if(!support)return p;
 const axis=p.getState('minecraft:cardinal_direction'),cross=axis==='east'||axis==='west';
 const large=p.type.id===LARGE_CABINET;
 const x=large ? .48 : .3783,z=large ? .38 : .2724;
 const depth=seatDepth(p,support,groundProfile,cross?corners(z,x):corners(x,z));
 return depth===current?p:p.withState(SEAT,depth);
}
export function fitPole(p,id,{links,profile},support,resolve){
 if(id!==POLE&&id!==FOOT)return;
 if(id===FOOT&&!support)return p;
 const base=profile==='base'||profile==='base_top';
 const facing=p.getState('minecraft:cardinal_direction')??'north';
 const depth=links===0&&base?seatDepth(p,support,groundProfile,polePt):0;
 if(depth){
  if(id===FOOT&&p.getState(SEAT)===depth&&p.getState('ct:pole_profile')===profile)return p;
  return resolve(FOOT,{[SEAT]:depth,'ct:pole_profile':profile,'ct:pole_links':0,'minecraft:cardinal_direction':facing});
 }
 if(id===FOOT)return resolve(POLE,{...shape(profile??'base_top',links,'none'),'minecraft:cardinal_direction':facing});
}
export function refreshCabinetOnSlope(block){
 try{const p=block?.permutation,n=fitCabinet(block,p);if(n!==p)block.setPermutation(n);}
 catch(e){if(!/unloaded|bound|invalid/i.test(String(e)))console.warn('[City1 slope] '+e);}
}

const LARGE_CABINET='ct:controller_large';
const SMALL_CABINET='ct:controller_small';
const CABINET_MOUNT='ct:cabinet_pole_mount';
export const isCabinetType=type=>type===CABINET||type===LARGE_CABINET||type===SMALL_CABINET;
const poleCabinetSupports=new Set([POLE,FOOT]);
const rearFace={north:[0,0,1],south:[0,0,-1],east:[-1,0,0],west:[1,0,0]};
export function fitSmallCabinet(b,p){
 if(p?.type?.id!==SMALL_CABINET)return p;
 const offset=rearFace[p.getState('minecraft:cardinal_direction')];
 if(!offset)return p;
 let rear;
 try{rear=b.offset({x:offset[0],y:offset[1],z:offset[2]});}catch{return p;}
 if(!rear)return p;
 const mounted=poleCabinetSupports.has(rear.typeId);
 return p.getState(CABINET_MOUNT)===mounted?p:p.withState(CABINET_MOUNT,mounted);
}
export function refreshCabinetSupport(b){
 refreshCabinetOnSlope(b);
 try{const p=b?.permutation,n=fitSmallCabinet(b,p);if(n!==p)b.setPermutation(n);}catch(e){
  if(!/unloaded|bound|invalid/i.test(String(e)))console.warn('[City1 cabinet] '+e);
 }
}
