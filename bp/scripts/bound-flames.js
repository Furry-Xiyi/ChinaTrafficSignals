import {POSES} from './bound-flame-data.js';
const LINKER='ct:linker', EFFECT='ct:green_bound_flame';
const RANGE=32, LIMIT=12;

export function position(raw,b,p) {
 const row=POSES[raw];
 if(!row)return;
 let point=row[0];
 for(const [conditions,other] of row[1]){
  if(conditions.every(([name,value])=>b.permutation.getState(name)===value))point=other;
 }
 let [x,y,z]=point;
 switch(b.permutation.getState('minecraft:cardinal_direction')){
  case 'south': [x,z]=[-x,-z];break;
  case 'west': [x,z]=[z,-x];break;
  case 'east': [x,z]=[-z,x];break;
 }
 return {x:p.x+.5+x,y:p.y+y,z:p.z+.5+z};
}
export function tickBoundFlames({world,traffic,boxes,bindings,readBlock,lampType}) {
 const dims=new Map();
 for(const p of world.getAllPlayers()){
  try{
   if(!traffic.isAdministrator(p))continue;
   if(p.getComponent('minecraft:equippable')?.getEquipment('Mainhand')?.typeId!==LINKER)continue;
   const dimension=p.dimension.id, origin=p.location;
   if(!dims.has(dimension)){
    dims.set(dimension,[]);
    for(const [cabinet,record] of boxes){
     if(record.d!==dimension)continue;
     for(const [key,lamp] of Object.entries(record.lamps??{})){
      if(bindings.get(key)===cabinet&&POSES[lamp.type])dims.get(dimension).push(lamp);
     }
    }
   }
   const near=[];
   for(const l of dims.get(dimension)){
    const {x,y,z}=l.p;
    const dist=(origin.x-x-.5)**2+(origin.y-y-.5)**2+(origin.z-z-.5)**2;
    if(dist<=RANGE*RANGE)near.push([dist,l]);
   }
   near.sort((a,b)=>a[0]-b[0]);
   let shown=0;
   for(const [,l] of near){
    if(shown>=LIMIT)break;
    try{
     const b=readBlock(dimension,l.p);
     if(!b||lampType(b)!==l.type)continue;
     const spot=position(b.typeId,b,l.p);
     if(!spot)continue;
     p.spawnParticle(EFFECT,spot);
     shown++;
    }catch{}
   }
  }catch{}
 }
}
