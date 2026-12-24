import {paintOptic} from './optic-runtime.js';

export const DUAL='ct:lane_double';
export const SIDES=['red','green','off'];
const safe=v=>SIDES.includes(v)?v:'red';
const blank=mode=>({mode:mode==='reversible'?'reversible':'independent',a:'red',b:'red',pending:null});
export function normalizeDual(l){
 const x=l?.dual??{}, v=blank(x.mode);
 if(v.mode==='independent')return {...v,a:safe(x.a),b:safe(x.b)};
 v.pending=['a','b'].includes(x.pending)?x.pending:null;
 if(!v.pending&&(x.a==='green')!==(x.b==='green'))v[x.a==='green'?'a':'b']='green';
 return v;
}
export function saveDual(l,mode,a,b,target){
 const old=normalizeDual(l), v=blank(mode);
 if(v.mode==='independent')return {...v,a:safe(a),b:safe(b)};
 if(!['a','b'].includes(target))return v;
 if(old.mode===v.mode&&old[target]==='green')return old;
 return {...v,pending:target};
}
export function confirmDual(l){
 const v=normalizeDual(l);
 if(v.mode==='reversible'&&v.pending){v[v.pending]='green';v.pending=null;}
 return v;
}
export const resetDual=l=>blank(normalizeDual(l).mode);
export function outputDual(l,powered,held){
 if(!powered)return ['off','off'];
 if(held)return ['red','red'];
 const v=normalizeDual(l);return [v.a,v.b];
}
export function paintDual(b,a='red',c='red',keep=true){
 try{paintOptic(b,{'ct:lane_a':a,'ct:lane_b':c},keep)}catch{}
}
