const byWorld=new WeakMap();
function entry(world){
 let x=byWorld.get(world);if(x)return x;
 x={listeners:new Set(),indexed:new Set(),supported:typeof world.afterEvents.entityLoad?.subscribe==='function'};
 byWorld.set(world,x);
 if(x.supported){
  world.afterEvents.entityLoad.subscribe(e=>{for(const fn of x.listeners)try{fn(e);}catch{}});
  world.afterEvents.worldLoad?.subscribe(()=>{for(const name of ['overworld','nether','the_end'])try{indexVisualDimension(world,world.getDimension(name));}catch{}});
 }
 return x;
}
export function onVisualLoad(world,fn){const x=entry(world);x.listeners.add(fn);return x.supported;}
export function indexVisualDimension(world,d){
 const x=entry(world);if(!x.supported)return false;
 if(x.indexed.has(d.id))return true;
 try{const rows=d.getEntities({families:['ct_city1_signal_visual']});x.indexed.add(d.id);
  for(const entity of rows)for(const fn of x.listeners)try{fn({entity});}catch{}
  return true;
 }catch{return false;}
}
