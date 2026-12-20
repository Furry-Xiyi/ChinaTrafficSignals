// Native block ownership stays in the two flank cells. The offset mesh
// physically crosses into the centre holder, so split the casing collision
// at the cell boundary instead of leaving a tiny click target by the rail.
export const MOUNT_HIT='ct:mount_hit_profile';
export const MOUNT_PITCH=7.80;
export const profiles=Object.freeze({
 1:{width:9.54263875,height:28.54346813},
 2:{width:8.26875000,height:16.53750000},
 3:{width:8.26875000,height:24.80625000},
});
export function hitProfile(type){
 return type==='ct:mounted_motor'||type==='ct:mounted_motor_bus'?1:
        type==='ct:mounted_pedestrian'?2:type==='ct:mounted_bicycle'?3:0;
}
export const encodeHitProfiles=(a,b)=>a+4*b;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export function mountBody(profile,center){
 const d=profiles[profile];if(!d)return undefined;
 return {origin:[center-d.width/2,8-d.height/2,-10.645],size:[d.width,d.height,3.18]};
}
export function clipMountBox(box,maxY=24){
 if(!box)return undefined;
 const mins=[-8,0,-8],maxs=[8,maxY,8];
 const a=box.origin.map((v,i)=>clamp(Math.ceil(v*64)/64,mins[i],maxs[i]));
 const b=box.origin.map((v,i)=>clamp(Math.floor((v+box.size[i])*64)/64,mins[i],maxs[i]));
 if(a.some((v,i)=>v>=b[i]))return undefined;
 return {origin:a,size:b.map((v,i)=>v-a[i])};
}
export function holderHeadBoxes(encoded){
 const profiles=[encoded%4,Math.floor(encoded/4)],pair=profiles.every(Boolean);
 return profiles.map((profile,i)=>clipMountBox(mountBody(profile,pair?(i?-MOUNT_PITCH:MOUNT_PITCH):0))).filter(Boolean);
}
export function mountedOwnerBox(profile,slot,center){
 return clipMountBox(mountBody(profile,center));
}
export function mountSelection(boxes){
 const fit=boxes.map(b=>clipMountBox(b,16)).filter(Boolean);
 if(!fit.length)return false;
 const min=[0,1,2].map(i=>Math.min(...fit.map(b=>b.origin[i])));
 const max=[0,1,2].map(i=>Math.max(...fit.map(b=>b.origin[i]+b.size[i])));
 return {origin:min,size:max.map((v,i)=>v-min[i])};
}
export function mountHitIndex(types,lateral,y){
 const pair=types.every(Boolean);
 const index=pair?(lateral>0?1:0):types.findIndex(Boolean);
 if(index<0)return -1;
 const p=profiles[hitProfile(types[index])];if(!p)return -1;
 const center=pair?(index?MOUNT_PITCH:-MOUNT_PITCH):0;
 if(Math.abs(lateral*16-center)>p.width/2+.08)return -1;
 if(Number.isFinite(y)&&Math.abs(y*16-8)>p.height/2+.08)return -1;
 return index;
}

