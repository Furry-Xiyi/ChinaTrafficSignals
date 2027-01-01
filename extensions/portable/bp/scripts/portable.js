import {system} from '@minecraft/server';
const dualArmStates=i=>Number.isInteger(i)&&((i>=65&&i<=91)||(i>=92&&i<=111&&(i-96)%5===0)||(i>=112&&i<=119));
export function dualHangerValid(face,above){
 try{if(String(face).toLowerCase()!=="down"||!above)return false;const p=above.permutation;const g=p.getState("ct:rod_group"),i=p.getState("ct:rod_index");return ["ct:pole","ct:pole_slope_foot"].includes(above.typeId)&&dualArmStates(g*15+i);}catch{return false;}
}
system.beforeEvents.startup.subscribe(({blockComponentRegistry})=>blockComponentRegistry.registerCustomComponent("ct:dual_hanger",{beforeOnPlayerPlace(e){let above;try{above=e.block.above();}catch{}if(!dualHangerValid(e.face,above))e.cancel=true;}}));
