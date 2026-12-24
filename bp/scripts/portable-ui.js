import {world,system,BlockPermutation} from '@minecraft/server';
const BASE='ct:portable_signal', HEAD='ct:portable_head';
const directions=['south','east','north','west'];
export const isPortable=t=>t===BASE||t===HEAD;
const read=(b,k)=>b.permutation.getState('ct:pt_'+k);
const OPTIC='ct:portable_optics';
const CONFIG='ct:pt_config', AUTO=27;
function neighbor(b,dy){
 try{return b.offset({x:0,y:dy,z:0})}catch{return undefined}
}
function clearAbove(b){
 const h=neighbor(b,1);
 if(!h?.isAir)return false;
 for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]]){
  let other;
  try{other=b.offset({x,y:0,z})}catch{}
  if(other?.typeId===BASE)return false;
 }
 return true;
}
const states=(m,f)=>Object.fromEntries(directions.map((k,i)=>['ct:pt_'+k,f(m[i])]));
// Upper 1 represents both types with a left arrow. Lower 1 represents both types with a right arrow.
const upper=[0,1,1,2,3],lower=[0,1,2,1,3];
function modes(b,h){
 return directions.map(k=>upper.findIndex((v,i)=>v===read(h,k)&&lower[i]===read(b,k)));
}
function update(block,values){
 let perm=block.permutation;
 for(const [k,v] of Object.entries(values))if(perm.getState(k)!==v)perm=perm.withState(k,v);
 if(!block.permutation.matches(block.typeId,values))block.setPermutation(perm);
}
function center(b){const p=b.location;return {x:p.x+.5,y:p.y,z:p.z+.5};}
function opticAt(b,create=false){
 const p=center(b);try{
  const list=b.dimension.getEntities({type:OPTIC,location:p,maxDistance:.2});
  const first=list.find(e=>e.isValid!==false);
  if(create){
   for(const e of list)if(e!==first)try{e.remove();}catch{}
   if(!first){const e=b.dimension.spawnEntity(OPTIC,p);try{e.setRotation({x:0,y:0});}catch{}return e;}
  }
  return first;
 }catch{return undefined;}
}
function config(e){const n=e?.getProperty(CONFIG);return Number.isInteger(n)&&n>=0&&n<=AUTO?n:AUTO;}
function manual(n){const step=Math.floor(n/3);return [step,n%3+(step%3===2?3:0)];}
export function applyPortable(b,h,m,n,right,automatic=n>=9){
 if(b?.typeId!==BASE||h?.typeId!==HEAD||m.length!==4||m.some(i=>!Number.isInteger(i)||i<0||i>=upper.length))return false;
 const e=opticAt(b);if(!e)return false;
 const c=automatic?AUTO:n*3+right%3;
 if(!Number.isInteger(c)||c<0||c>AUTO)return false;
 update(h,states(m,i=>upper[i]));
 update(b,states(m,i=>lower[i]));
 e.setProperty(CONFIG,c);
 return true;
}
// Absolute world ticks preserve synchronization across unloaded chunks. Each stage has an all-red gap.
export function cycle(m,ticks){
 const seq=[];
 for(let axis=0;axis<2;axis++){
  const pair=[m[axis],m[axis+2]];
  if(pair.every(v=>v===4))continue;
  const n=9+axis*4,r=6+axis*2;
  seq.push([15,n,r],[3,n+1,r+1],[2,17,0]);
  if(pair.some(v=>v===1||v===2))seq.push([7,n+2,0],[3,n+3,0],[2,17,0]);
 }
 if(!seq.length)return [17,0];
 let t=Math.floor(ticks/20)%seq.reduce((s,a)=>s+a[0],0);
 for(const [duration,n,r] of seq){if(t<duration)return [n,r];t-=duration}
 return [17,0];
}
export async function portableUI({player,b,Menu,tr,fail,traffic}){
 const base=b.typeId===HEAD?neighbor(b,-1):b,h=neighbor(base,1);
 if(base?.typeId!==BASE||h?.typeId!==HEAD)throw fail('stale');
 const optic=opticAt(base);if(!optic)throw fail('stale');
 const m=modes(base,h), saved=config(optic), automatic=saved===AUTO;
 const [n,oldRight]=automatic?cycle(m,world.getAbsoluteTime()):manual(saved);
 const label=k=>tr('pt_'+k), choices=keys=>keys.map((key,i)=>[i,label(key)]);
 const form=new Menu(player,label('name')).text(label('hint'));
 const pick=directions.map((d,i)=>form.select(label(d),choices(['round','full','ls','sr','off']),m[i]));
 const auto=form.select(label('mode'),choices(['auto','manual']),automatic?0:1);
 const colors=choices(['red','yellow','green']);
 const left=form.select(label('left'),colors,automatic?0:Math.floor(n/3));
 const thru=form.select(label('through'),colors,automatic?0:n%3);
 const right=form.select(label('right'),colors,automatic?0:oldRight%3);
 if(await form.action('uiSave').show()!=='uiSave')return;
 if(!traffic.canUse(player))throw fail('trafficDenied');
 if(base.typeId!==BASE||h.typeId!==HEAD||modes(base,h).join()!==m.join()||
  opticAt(base)?.id!==optic.id||config(optic)!==saved)throw fail('stale');
 const next=pick.map(f=>f());
 const [step,r]=auto()===0?cycle(next,world.getAbsoluteTime()):[left()*3+thru(),right()+(thru()===2?3:0)];
 if(!applyPortable(base,h,next,step,r,auto()===0))throw fail('stale');
}