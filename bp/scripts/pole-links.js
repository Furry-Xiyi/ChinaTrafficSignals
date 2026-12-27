import {readShape,updateShape,shape,setBus,busSymbol} from './shapes.js';
import {deferMount} from './defer.js';
import {refreshArmHeads} from './arm-fit.js';
import {isPolePart,poleProfile} from './logic.js';
import {groundProfile,fitPole} from './slope-mount.js';
import {emptySlopeSpace,sameEmptyChange,slopeReads,stateSignature,dependencyMemo,profileID} from './slope-kit/cache.js';
export const POLE_LINKS='ct:pole_links';
const PROFILE='ct:pole_profile';
export const POLE_SIDES=Object.freeze([[0,0,-1],[1,0,0],[0,0,1],[-1,0,0]].map(Object.freeze));
const UP=[0,1,0],DOWN=[0,-1,0];
const typeOf=b=>{try{return b?.typeId;}catch{return undefined;}};
const coords=b=>({x:b.x,y:b.y,z:b.z});
// A solid neighbor is not a vertical connection for a horizontal arm.
function isGroundedPole(support,type,links,id){
 if(links!==0||emptySlopeSpace(support))return false;
 return !!groundProfile(support)||(support.isSolid??(!support.isAir&&!support.isLiquid&&!['minecraft:air','minecraft:water','minecraft:lava'].includes(type)));
}
function find(d,p,[x,y,z]){
 try{return d.getBlock({x:p.x+x,y:p.y+y,z:p.z+z});}catch{return undefined;}
}
const state=(p,k)=>{try{return readShape(p,k);}catch{return undefined;}};
export const ARM_TAPER='ct:arm_taper';
const opposite=i=>(i+2)%4;
function tipOffset(p,i){
 const [x,y,z]=POLE_SIDES[i];
 return {x:p.x+x,y:p.y+y,z:p.z+z};
}
function straightSides(links){
 return links===5?[0,2]:links===10?[1,3]:[];
}
// A one/two-cell arm seated on a vertical pole keeps its inboard profile.
export function rootedShortArm(d,pos,links,profile,readShape){
 const here=readShape(pos);
 if(!here||here.links!==links)return false;
 const bit=i=>1<<i;
 const ray=(root,k)=>{
  if(!root?.s||root.s.arm||!root.s.upright||!(root.s.links&bit(k)))return false;
  const one=tipOffset(root.p,k), s=readShape(one), back=opposite(k);
  if(!s?.arm)return false;
  if(s.links===bit(back)) return true;
  if(s.links!==(bit(k)|bit(back)))return false;
  const two=readShape(tipOffset(one,k));
  return two?.arm===true&&two.links===bit(back);
 };
 if(profile!=='arm'){
  const k=Math.log2(links);
  return Number.isInteger(k)&&k>=0&&k<4&&ray({p:pos,s:here},k);
 }
 for(let k=0;k<4;k++){
  if(!(links&bit(k)))continue;
  const one=tipOffset(pos,k),s=readShape(one);
  if(ray({p:one,s},opposite(k)))return true;
  if(here.links!==bit(k)||!s?.arm||s.links!==(bit(k)|bit(opposite(k))))continue;
  const two=tipOffset(one,k);
  if(ray({p:two,s:readShape(two)},opposite(k)))return true;
 }
 return false;
}
export function poleArmTaper(d,pos,links,profile,read){
 if(!(links===1||links===2||links===4||links===8||links===5||links===10))return 'none';
 const seen=new Map(),get=read??slopeReads(d);
 const cachedFind=(p,off)=>get(p.x+off[0],p.y+off[1],p.z+off[2]);
 function shape(p){
  const k=p.x+','+p.y+','+p.z;
  if(seen.has(k))return seen.get(k);
  // A border chunk is not air. Refuse a provisional taper without its actual topology.
  const own=typeOf(cachedFind(p,[0,0,0]));
  // The current position can be queried before placement; it is the one known virtual pole.
  const virtual=pos.x===p.x&&pos.y===p.y&&pos.z===p.z;
  const a=typeOf(cachedFind(p,UP)), support=cachedFind(p,DOWN), b=typeOf(support);
  let mask=0,result;
  if((isPolePart(own)||virtual)&&a!==undefined&&b!==undefined){
   let known=true;
   for(const [i,dir] of POLE_SIDES.entries()){
    const np=tipOffset(p,i), place=pos.x===np.x&&pos.y===np.y&&pos.z===np.z;
    const n=place?'ct:pole':typeOf(cachedFind(p,dir));
    if(n===undefined){known=false;break;}
    if(isPolePart(n))mask|=1<<i;
   }
   const upright=isPolePart(a)||isPolePart(b);
   if(known)result={links:mask,arm:!upright&&!isGroundedPole(support,b,mask,own),upright};
  }
  seen.set(k,result);return result;
 }
 function startDirection(p,section){
  if(!section?.arm)return -1;
  const sides=straightSides(section.links);
  if(!sides.length)return -1;
  const eligible=[];
  for(const outward of sides){
   const back=opposite(outward);
   const previous=shape(tipOffset(p,back));
   const midPos=tipOffset(p,outward),mid=shape(midPos);
   if(!previous||!mid)return -1;
   // Reject a short floating span whose other side is itself a free tip.
   if(previous.arm&&previous.links===(1<<outward))continue;
   if(!mid.arm||mid.links!==section.links)continue;
   const neckPos=tipOffset(midPos,outward),neck=shape(neckPos);
   if(!neck?.arm||neck.links!==section.links)continue;
   // Two free ends must not compete for the same cells.
   let q=tipOffset(p,back),s=previous;
   for(let j=1;j<3&&s?.arm&&s.links===section.links;j++){
    q=tipOffset(q,back);s=shape(q);
   }
   if(!s||(s.arm&&s.links===(1<<outward)))continue;
   const tip=shape(tipOffset(neckPos,outward));
   if(!tip)return -1;
   if(tip.arm&&tip.links===(1<<back))eligible.push(outward);
  }
  return eligible.length===1?eligible[0]:-1;
 }
 const here=shape(pos);
 if(rootedShortArm(d,pos,links,profile,shape))return 'rooted_short';
 if(profile!=='arm'||!here?.arm||here.links!==links)return 'none';
 const sides=straightSides(links),variant=(name,i)=>name+(i<2?'_neg':'_pos');
 if(sides.length){
  const start=startDirection(pos,here);
  if(start>=0)return variant('start',start);
  for(const outward of sides){
   const p=tipOffset(pos,opposite(outward)),prev=shape(p);
   if(startDirection(p,prev)===outward)return variant('step',outward);
   const begin=tipOffset(p,opposite(outward));
   if(startDirection(begin,shape(begin))===outward)return variant('neck',outward);
  }
  return 'none';
 }
 const back=Math.log2(links),mid=tipOffset(pos,back),begin=tipOffset(tipOffset(mid,back),back);
 return startDirection(begin,shape(begin))===opposite(back)?'thin':'none';
}
export function poleState(d,pos,old,id,read){
 const get=read??slopeReads(d),at=off=>get(pos.x+off[0],pos.y+off[1],pos.z+off[2]);
 let links=state(old,POLE_LINKS);
 links=Number.isInteger(links)&&links>=0&&links<=15?links:0;
 for(const [i,s] of POLE_SIDES.entries()){
  const neighbor=typeOf(at(s));
  // An unavailable adjacent chunk is not air. Keep its previous bit until
  // the owner's next tick can see a real loaded neighbor.
  if(neighbor===undefined)continue;
  links=isPolePart(neighbor)?links|(1<<i):links&~(1<<i);
 }
 const a=at(UP),b=at(DOWN),above=typeOf(a),below=typeOf(b);
 let profile=state(old,PROFILE);
 if(above!==undefined&&below!==undefined){
  const up=isPolePart(above),down=isPolePart(below);
  profile=poleProfile(up,down,!down&&isGroundedPole(b,below,links,id),links!==0,id);
 }
 return {links,profile};
}
function resolve(d,pos,b,p,id,resolvePermutation,read=slopeReads(d)){
 const {links,profile}=poleState(d,pos,p,id,read);
 const fitted=resolvePermutation?fitPole(p,id,{links,profile},read(pos.x,pos.y-1,pos.z),resolvePermutation):undefined;
 let q=fitted??p;
 const oldTaper=state(q,ARM_TAPER);
 if(oldTaper!==undefined)q=updateShape(q,profile,links,poleArmTaper(d,pos,links,profile,read));
 if(b&&q!==p)b.setPermutation(q);
 if(b&&q!==p&&oldTaper!==undefined&&(oldTaper!=='none'||state(q,ARM_TAPER)!=='none'))refreshArmHeads(b);
 return q;
}
const poleMemo=dependencyMemo(b=>{
 if(!b)return undefined;
 // The taper algorithm only reads pole type, not saved angle/links. Other
 // blocks are physical supports; authored ground state is shape-sensitive.
 if(isPolePart(typeOf(b)))return typeOf(b);
 return stateSignature(b,profileID(typeOf(b)));
});
export function updatePole(b,resolvePermutation){
 try{const id=typeOf(b);if(!isPolePart(id))return false;
  const old=b.permutation;return poleMemo(b,read=>resolve(b.dimension,coords(b),b,old,id,resolvePermutation,read)!==old);
 }catch{return false;}
}
export function poleComponent(system,resolvePermutation){
 return {
  beforeOnPlayerPlace(e){
   if(e.cancel)return;
   try{
    const p=e.permutationToPlace,id=p?.type?.id;
    if(isPolePart(id))e.permutationToPlace=resolve(e.block.dimension,coords(e.block),null,p,id,resolvePermutation);
   }catch{}
  },
  onPlace({block}){
   try{
    const d=block.dimension,p=coords(block);
    system.run(()=>{
     const b=find(d,p,[0,0,0]);if(!isPolePart(typeOf(b)))return;
     updatePole(b,resolvePermutation);
     for(const dir of [...POLE_SIDES,UP,DOWN])updatePole(find(d,p,dir),resolvePermutation);
    });
   }catch{}
  },
  onNeighborChanged(e){
   const block=e.block;let topology=false,relevant=true;
   try{
    const rows=e.getChanges?.();
    if(rows){relevant=false;for(const c of rows){
     const a=c.previousPermutation,b=c.blockPermutation,old=a?.type?.id,id=b?.type?.id;
     const pole=isPolePart(old)||isPolePart(id);
     if(pole&&(old!==id||[POLE_LINKS,PROFILE,ARM_TAPER].some(k=>state(a,k)!==state(b,k)))){topology=true;relevant=true;}
     // Foundation geometry may change without changing type (slope state).
     if(String(c.direction).toLowerCase()==='down'&&!sameEmptyChange(c))relevant=true;
    }}
   }catch{}
   if(!relevant)return;
   deferMount(block);
   if(topology){
    const d=block.dimension,p=coords(block);
    for(const [x,y,z] of POLE_SIDES)for(let j=1;j<=4;j++){
     const b=find(d,p,[x*j,y*j,z*j]);if(!isPolePart(typeOf(b)))break;deferMount(b);
    }
   }
  },
  onNamedTick(e){
   if(e.name!=='xy_city_refresh'||!e.isMine())return;
   const block=e.block;
   updatePole(block,resolvePermutation);
  },
  onTick({block}){updatePole(block,resolvePermutation);}
 };
}
export function poleNeighbourChange(block,changedID,resolvePermutation){
 try{
  const d=block.dimension,p=coords(block);
  if(isPolePart(changedID)){
   refreshArmHeads(block);
   for(const dir of [...POLE_SIDES,UP,DOWN])updatePole(find(d,p,dir),resolvePermutation);
  }else{
   // Non-pole edits cannot create or remove links. Only a new or removed
   // foundation can change a pole's vertical base profile.
   updatePole(find(d,p,UP),resolvePermutation);
  }
 }catch{}
}

