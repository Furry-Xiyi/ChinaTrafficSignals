// The powered lamp remains two data/render blocks. This third block owns only
// the otherwise uncovered upper housing, solar support and slanted panel collision.
export const PORTABLE_TOP='ct:portable_top';
const BASE='ct:portable_signal',HEAD='ct:portable_head',AIR='minecraft:air';
function offset(block,dy){try{return block?.offset({x:0,y:dy,z:0});}catch{return undefined;}}
function erase(block){try{if(block?.typeId===PORTABLE_TOP)block.setType(AIR);}catch{}}
// The raised panel reaches a little into the fourth cell, so new placement
// requires that clearance as well, but does not occupy it with another block.
export function portableTopHasClearance(base){
 try{return !!offset(base,2)?.isAir&&!!offset(base,3)?.isAir;}catch{return false;}
}
export function syncPortableTop(base,head){
 try{
  if(base?.typeId!==BASE||head?.typeId!==HEAD)return;
  const top=offset(base,2);
  if(top?.typeId===AIR)top.setType(PORTABLE_TOP);
 }catch{}
}
export function removePortableTop(base){erase(offset(base,2));}
export function validatePortableTop(top){
 try{
  if(top?.typeId!==PORTABLE_TOP)return;
  const head=offset(top,-1),base=offset(top,-2);
  // Never assume a currently unloaded or out-of-world block means deletion.
  if(!head||!base)return;
  if(head.typeId!==HEAD||base.typeId!==BASE)erase(top);
 }catch{}
}
