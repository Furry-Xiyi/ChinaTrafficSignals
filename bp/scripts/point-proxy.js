export const POINT_IDS=Object.freeze({red:'ct:signal_point_red',yellow:'ct:signal_point_yellow',green:'ct:signal_point_green'});
export const DIRS=Object.freeze({north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]});
export const OPPOSITE=Object.freeze({north:'south',south:'north',east:'west',west:'east'});
const TYPES=new Set(Object.values(POINT_IDS)),SIDE='ct:point_side';
export const POINT_LAYER='ct:point_layer';
export const portablePointClaims=new Map();
export function pointLayer(block){try{return block.permutation.getState(POINT_LAYER)??0}catch{return 0}}
const loc=(b)=>({x:b.x,y:b.y,z:b.z}),idOf=(dim,p)=>dim.id+'|'+p.x+','+p.y+','+p.z;
const add=(p,face,sign=1)=>({x:p.x+DIRS[face][0]*sign,y:p.y,z:p.z+DIRS[face][1]*sign});
function get(dim,p){try{return dim.getBlock(p)}catch{return undefined}}
function own(b,face,layer=0){try{return !!b&&TYPES.has(b.typeId)&&b.permutation.getState(SIDE)===face&&pointLayer(b)===layer}catch{return false}}
// No terrain writes except exact air or our own verified one-cell claim.
export function createPointProxy(resolve,now,portableColor){
 const owners=new Map();let writes=0;
 function erase(c){const b=get(c.dim,c.target);if(own(b,c.face)){try{b.setType('minecraft:air');writes++;}catch{}}}
 function clearOwner(id){const old=owners.get(id);if(!old)return;owners.delete(id);for(const c of old.values())erase(c);}
 function sync(b,wanted,kind='main',mode=undefined){
  if(!b||!b.dimension)return;const dim=b.dimension,p=loc(b),id=idOf(dim,p),tick=now();let old=owners.get(id);if(!old){old=new Map();if(Object.keys(wanted).length)owners.set(id,old)}
  for(const [face,c]of old)if(!Object.hasOwn(wanted,face)||!POINT_IDS[wanted[face]]){old.delete(face);erase(c)}
  for(const [face,col]of Object.entries(wanted)){if(!DIRS[face]||!POINT_IDS[col])continue;let c=old.get(face);if(c&&c.color===col&&c.ownerType===b.typeId&&c.mode===mode&&tick-c.at<80)continue;
   const target=add(p,face),v=get(dim,target);c={dim,p,target,id,face,color:col,ownerType:b.typeId,mode,kind,at:tick};old.set(face,c);
   try{if(!v)continue;if(v.typeId===POINT_IDS[col]&&own(v,face))continue;if(v.typeId!=='minecraft:air'&&!own(v,face))continue;v.setPermutation(resolve(POINT_IDS[col],{[SIDE]:face}));writes++;}catch{}
  }
  if(!old.size)owners.delete(id);
 }
 function validate(block){try{if(!TYPES.has(block.typeId))return;const face=block.permutation.getState(SIDE);if(!DIRS[face])return;const dim=block.dimension,p=add(loc(block),face,-1),parent=get(dim,p);if(!parent)return;const id=idOf(dim,p);
  const layer=pointLayer(block);
  // Each portable row owns an explicitly tagged projection. Top row can
  // project above the upper support block, so derive the base by row index.
  if(layer>=1&&layer<=3){
   const base=get(dim,{x:p.x,y:p.y-layer,z:p.z}),head=get(dim,{x:p.x,y:p.y-layer+1,z:p.z});
   if(!base||!head)return;
   if(base.typeId==='ct:portable_signal'&&head.typeId==='ct:portable_head'){
    const current=portablePointClaims.get(idOf(dim,loc(base)));
    const expected=current?current.colors[layer-1][face]:portableColor?.(dim,base,face,layer);
    if(expected===undefined||POINT_IDS[expected]===block.typeId)return;
   }
   if(own(block,face,layer)){block.setType('minecraft:air');writes++;}
   return;
  }
  // Unlayered portable projections are from old builds; retire them.
  // Ordinary owner validation stays unchanged.
  if(parent.typeId!=='ct:portable_head'){const c=owners.get(id)?.get(face);if(c&&c.ownerType===parent.typeId&&POINT_IDS[c.color]===block.typeId&&parent.permutation.getState('ct:optic_mode')===c.mode)return;}
  if(own(block,face)){block.setType('minecraft:air');writes++;}
 }catch{}}
 return {sync,clearOwner,validate,debug:()=>({owners:owners.size,writes})};
}
