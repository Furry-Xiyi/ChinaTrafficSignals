import {uprightCorrection} from './upright-clearance.js';
import {POSES,MONITOR_POSES} from './bound-flame-data.js';
const LINKER='ct:linker', EFFECT='ct:green_bound_flame';
const RANGE=32, LIMIT=12;
const SELECTED='ct:yellow_selection_flame', AVAILABLE='ct:red_selection_flame';
const scanCache=new WeakMap(), lampTypes=Object.keys(POSES), monitorTypes=Object.keys(MONITOR_POSES), CELL=16;
// Player.spawnParticle returns void; no private emitter deletion API exists.
// Renew finite steady emitters only before expiry, not every 10-tick snapshot.
// Expired entries are pruned on every pass so exiting context cannot renew.
const leases=new Map(), BOUND_TICKS=50, SELECTION_TICKS=20;
function beginLeases(player,now){
 const dimension=player.dimension.id;
 let row=leases.get(player.id);
 if(!row||row.dimension!==dimension){
  row={dimension,entries:new Map(),seen:new Set()};leases.set(player.id,row);
 }
 row.seen.clear();
 return row;
}
function showFlame(player,row,effect,spot,now){
 const signature=effect+':'+spot.x+','+spot.y+','+spot.z;
 row.seen.add(signature);
 const due=row.entries.get(signature);
 if(due!==undefined&&now<due)return;
 player.spawnParticle(effect,spot);
 row.entries.set(signature,now+(effect===EFFECT?BOUND_TICKS:SELECTION_TICKS));
}
function endLeases(row,now){for(const [id,due] of row.entries)if(due<=now&&!row.seen.has(id))row.entries.delete(id);}


export function position(raw,b,p) {
 const device=MONITOR_POSES[raw];
 const row=device?device[b.permutation.getState('ct:monitor_mount_type')]:POSES[raw];
 if(!row)return;
 let point=row;
 const perm=b.permutation;
 while(typeof point[0]==='string'){
  const [name,cases,otherwise]=point;
  point=cases[perm.getState(name)]??otherwise;
 }
 let [x,y,z]=point;
 if(!device&&b.permutation.getState('ct:arm_back_fit')==='upright')z-=uprightCorrection(raw);
 switch(b.permutation.getState('minecraft:cardinal_direction')){
  case 'south': [x,z]=[-x,-z];break;
  case 'west': [x,z]=[z,-x];break;
  case 'east': [x,z]=[-z,x];break;
 }
 return {x:p.x+.5+x,y:p.y+y,z:p.z+.5+z};
}
const distance=(a,b)=>(a.x-b.x-.5)**2+(a.y-b.y-.5)**2+(a.z-b.z-.5)**2;
function createScan(origin,dimension,tick){
 const center={x:Math.floor(origin.x),y:Math.floor(origin.y),z:Math.floor(origin.z)};
 const tiles=[];
 let ymin=-64,ymax=319;
 try{const h=dimension.heightRange;if(Number.isFinite(h?.min)&&Number.isFinite(h?.max)){ymin=h.min;ymax=h.max-1;}}catch{}
 for(let x=-RANGE;x<RANGE;x+=CELL)for(let z=-RANGE;z<RANGE;z+=CELL)for(let y=-RANGE;y<RANGE;y+=CELL){
  const a={x:center.x+x,y:Math.max(ymin,center.y+y),z:center.z+z};
  const b={x:a.x+CELL-1,y:Math.min(ymax,center.y+y+CELL-1),z:a.z+CELL-1};
  if(a.y>b.y)continue;
  const d=distance(origin,{x:a.x+7,y:(a.y+b.y)/2,z:a.z+7});
  tiles.push({a,b,d,rows:new Map()});
 }
 tiles.sort((a,b)=>a.d-b.d);
 return {center,tiles,cursor:0,again:tick};
}
export function tickSelectionFlames({player,session,bindings,monitorOwners,readBlock,lampType,canBind,within,key,makeVolume,now,budget,lease}){
 const dim=player.dimension, origin=player.location,d=dim.id;
 const box=session.box,monitor=session.monitor===true;
 const owners=monitor?monitorOwners:bindings,includeTypes=monitor?monitorTypes:lampTypes;
 if(!owners)return;
 const cabinet=readBlock(d,box.p)?.typeId;
 if(!cabinet)return;
 let cache=scanCache.get(session);
 if(!cache||cache.monitor!==monitor||cache.dimension!==d||Math.max(...['x','y','z'].map(k=>Math.abs(origin[k]-cache.center[k])))>=8){
  cache=createScan(origin,dim,now);cache.monitor=monitor;cache.dimension=d;scanCache.set(session,cache);
 }
 if(cache.cursor>=cache.tiles.length&&now>=cache.again){cache.cursor=0;}
 for(let i=0;i<4&&budget.remaining>0&&cache.cursor<cache.tiles.length;i++){
  budget.remaining--;const tile=cache.tiles[cache.cursor++];
  try{
   const v=dim.getBlocks(makeVolume(tile.a,tile.b),{includeTypes},true);
   const rows=new Map();
   for(const loc of v.getBlockLocationIterator())rows.set(key(d,loc),{x:loc.x,y:loc.y,z:loc.z});
   tile.rows=rows;
  }catch{}
  if(cache.cursor===cache.tiles.length)cache.again=now+40;
 }
 const selected=session.items, seen=new Set(), rows=[];
 // Selected lamps take precedence even before their tile is scanned.
 for(const [id,lamp] of selected){if(lamp.d===d){rows.push([0,distance(origin,lamp.p),id,lamp.p]);seen.add(id);}}
 for(const tile of cache.tiles)for(const [id,pos] of tile.rows){
  if(seen.has(id))continue;seen.add(id);
  rows.push([1,distance(origin,pos),id,pos]);
 }
 rows.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 let shown=0;
 for(const [priority,dist,id,pos] of rows){
  if(shown>=64)break;
  if(dist>RANGE*RANGE||owners.has(id)||!within(box.p,pos))continue;
  try{
   const block=readBlock(d,pos),type=lampType(block);
   if(!block||!(monitor?MONITOR_POSES:POSES)[block.typeId]||!canBind(cabinet,type))continue;
   if(monitor&&typeof block.permutation.getState('ct:monitor_active')!=='boolean')continue;
   if(priority===0&&selected.get(id)?.type!==type)continue;
   const spot=position(block.typeId,block,pos);
   if(!spot)continue;
   showFlame(player,lease,priority===0?SELECTED:AVAILABLE,spot,now);shown++;
  }catch{}
 }
}
export function tickBoundFlames({world,traffic,boxes,bindings,monitorOwners,readBlock,lampType,sessions,canBind,within,key,makeVolume,now=0}) {
 const dims=new Map(),budget={remaining:8},active=new Set(),online=new Set();
 for(const p of world.getAllPlayers()){
  online.add(p.id);
  try{
   const s=sessions?.get(p.id), selection=s&&!s.remove&&!s.invalid&&boxes.get(s.id)===s.box&&s.rev===s.box.rev&&s.box.d===p.dimension.id&&traffic.canOpen(p,s.box.owner);
   if(!selection&&!traffic.isAdministrator(p))continue;
   if(p.getComponent('minecraft:equippable')?.getEquipment('Mainhand')?.typeId!==LINKER)continue;
   const lease=beginLeases(p,now);active.add(p.id);
   if(selection){tickSelectionFlames({player:p,session:s,bindings,monitorOwners,readBlock,lampType,canBind,within,key,makeVolume,now,budget,lease});endLeases(lease,now);continue;}
   const dimension=p.dimension.id, origin=p.location;
   if(!dims.has(dimension)){
    dims.set(dimension,[]);
    for(const [cabinet,record] of boxes){
     if(record.d!==dimension)continue;
     if(monitorOwners&&record.devices){
      for(const [k,device] of Object.entries(record.devices)){
       if(monitorOwners.get(k)===cabinet&&MONITOR_POSES[device.type])dims.get(dimension).push(device);
      }
     }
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
     showFlame(p,lease,EFFECT,spot,now);
     shown++;
    }catch{}
   }
   endLeases(lease,now);
  }catch{}
 }
 for(const [id,row] of leases){if(!online.has(id)){leases.delete(id);continue;}if(!active.has(id)){row.seen.clear();endLeases(row,now);if(!row.entries.size)leases.delete(id);}}
}
