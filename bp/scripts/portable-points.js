import {POINT_IDS,DIRS,POINT_LAYER,pointLayer,portablePointClaims} from './point-proxy.js';
import {portableRowColor} from './portable-point-colors.js';
const FACE='ct:point_side',faces=['south','east','north','west'],types=new Set(Object.values(POINT_IDS));
const key=b=>b.dimension.id+'|'+b.x+','+b.y+','+b.z;
function get(dim,p){try{return dim.getBlock(p)}catch{return undefined}}
const target=(b,face,layer)=>({x:b.x+DIRS[face][0],y:b.y+layer,z:b.z+DIRS[face][1]});
function owns(b,face,layer){try{return b&&types.has(b.typeId)&&b.permutation.getState(FACE)===face&&pointLayer(b)===layer}catch{return false}}
const empty=()=>[{}, {}, {}];
// Only portable rows carry layer1–3. Ordinary signal proxies keep layer0.
// At one cell forward, row centers use the nearest distinct elevations:
// bottom y+1, middle y+2, top y+3 (actual lens centers 1.44,2.03,2.63).
export function createPortablePoints(resolve,now){
 function update(b,m,phase,right,greenOff=false){
  const colors=empty();
  for(let i=0;i<4;i++)for(let layer=1;layer<=3;layer++)colors[layer-1][faces[i]]=m?portableRowColor(faces[i],m[i],phase,right,layer,greenOff):null;
  const id=key(b),old=portablePointClaims.get(id),t=now();
  // Publish desired colors before block writes; lifetime validation must not
  // use a previous actor property during the same tick as a phase transition.
  const next={colors,checked:[]};portablePointClaims.set(id,next);
  for(let layer=1;layer<=3;layer++)for(let i=0;i<4;i++){
   const face=faces[i],index=(layer-1)*4+i,col=colors[layer-1][face];
   if(old&&old.colors[layer-1][face]===col&&t-(old.checked[index]??-Infinity)<80){next.checked[index]=old.checked[index];continue;}
   const cell=get(b.dimension,target(b,face,layer));
   if(!cell)continue;
   // Migrate the previous one-per-face portable light on its head row.
   const legacy=layer===1&&owns(cell,face,0);
   const own=owns(cell,face,layer);
   try{
    if(col){
     if(own&&cell.typeId===POINT_IDS[col]){next.checked[index]=t;continue;}
     if(cell.typeId!=='minecraft:air'&&!own&&!legacy)continue;
     cell.setPermutation(resolve(POINT_IDS[col],{[FACE]:face,[POINT_LAYER]:layer}));
    }else if(own||legacy)cell.setType('minecraft:air');
    next.checked[index]=t;
   }catch{}
  }
 }
 function clear(b){
  // Always inspect the twelve tagged cells, including those restored from
  // disk before script memory was populated. Never erase a foreign claim.
  portablePointClaims.delete(key(b));
  const head=get(b.dimension,{x:b.x,y:b.y+1,z:b.z}),legacyAllowed=head&&(head.typeId==='ct:portable_head'||head.typeId==='minecraft:air');
  for(let layer=1;layer<=3;layer++)for(const face of faces){
   const cell=get(b.dimension,target(b,face,layer));
   try{if(owns(cell,face,layer)||(layer===1&&legacyAllowed&&owns(cell,face,0)))cell.setType('minecraft:air');}catch{}
  }
 }
 return {update,clear,release:id=>portablePointClaims.delete(id)};
}
