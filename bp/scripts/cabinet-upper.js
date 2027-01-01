// The invisible upper collision is owned only by the large cabinet directly below.
// Never replace terrain, liquids, or another add-on's block.
export const LARGE_CABINET='ct:controller_large', CABINET_UPPER='ct:controller_large_upper';
const SEAT='ct:slope_seat', FACE='minecraft:cardinal_direction';
const UPPER_SEAT='ct:upper_seat', UPPER_FACE='ct:upper_face', UPPER_OPEN='ct:upper_open';
const faces=new Set(['north','east','south','west']);
const air='minecraft:air';
function adjacent(block,dy){try{return block.offset({x:0,y:dy,z:0});}catch{return undefined;}}
function fitsUpper(p){const n=p?.getState(SEAT);return Number.isInteger(n)&&n>=0&&n<=6;}
export function createCabinetUpper({resolve,system,fitPlacement=(b,p)=>p}){
 function erase(b){try{if(b?.typeId===CABINET_UPPER)b.setType(air);}catch{}}
 function remove(base){erase(adjacent(base,1));}
 function sync(base){
  try{
   if(base?.typeId!==LARGE_CABINET)return;
   const p=base.permutation,h=adjacent(base,1);
   if(!h)return; // Unloaded or out-of-world never implies deletion.
   if(!fitsUpper(p)){erase(h);return;}
   const face=p.getState(FACE),seat=p.getState(SEAT),step=p.getState('ct:door_step');
   if(!faces.has(face))return;
   const wanted={[UPPER_SEAT]:seat,[UPPER_FACE]:face,[UPPER_OPEN]:step===12||step===14};
   if(h.typeId===CABINET_UPPER&&h.permutation.matches(CABINET_UPPER,wanted))return;
   if(h.typeId!==air&&h.typeId!==CABINET_UPPER)return;
   h.setPermutation(resolve(CABINET_UPPER,wanted));
  }catch{}
 }
 function validate(h){
  try{
   if(h?.typeId!==CABINET_UPPER)return;
   const base=adjacent(h,-1);if(!base)return;
   if(base.typeId!==LARGE_CABINET)erase(h);
   else sync(base);
  }catch{}
 }
 function refresh(block){if(block?.typeId===LARGE_CABINET)sync(block);else if(block?.typeId===CABINET_UPPER)validate(block);}
 function schedule(block){
  try{const d=block.dimension,p=block.location;system.run(()=>{try{refresh(d.getBlock(p));}catch{}});}catch{}
 }
 function beforePlace(e){
  const p=e.permutationToPlace;
  if(p.type.id===CABINET_UPPER){e.cancel=true;return;}
  if(p.type.id!==LARGE_CABINET)return;
  const fitted=fitPlacement(e.block,p);
  if(!fitsUpper(fitted))return;
  const above=adjacent(e.block,1);
  if(!above||above.typeId!==air)e.cancel=true;
 }
 function register(registry){
  registry.registerCustomComponent('ct:cabinet_upper',{
   beforeOnPlayerPlace:beforePlace,
   onPlace:({block})=>refresh(block),
   onBreak({block,brokenBlockPermutation}){
    if(brokenBlockPermutation.type.id===LARGE_CABINET)remove(block);
   },
   onTick:({block})=>refresh(block),
   onNeighborChanged(e){
    const b=e.block,dir=b.typeId===CABINET_UPPER?'down':'up';
    try{
     const rows=e.getChanges?.();
     if(rows&&!rows.some(c=>String(c.direction).toLowerCase()===dir))return;
    }catch{}
    schedule(b);
   }
  });
 }
 return {sync,remove,validate,beforePlace,register};
}
