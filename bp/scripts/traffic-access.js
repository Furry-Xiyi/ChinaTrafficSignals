const STORE='ct:traffic_access_v1';
const MAX=128;
const norm=x=>String(x??'').trim().toLowerCase();
const valid=p=>{try{return p?.typeId==='minecraft:player'&&p.isValid!==false&&typeof p.id==='string';}catch{return false;}};
export const operations=['on','off','add','remove','list'];
export function createTrafficAccess({world,isOperator,onChange=()=>{}}){
 let enabled=true,list=new Map(),ready=false,writable=false;
 const op=p=>{try{return valid(p)&&!!isOperator(p);}catch{return false;}};
 function load(){
  writable=true;
  try{
   const json=world.getDynamicProperty(STORE);
   if(json===undefined){enabled=false;list=new Map();}
   else{
    const data=JSON.parse(json);
    if(typeof data.enabled!=='boolean'||!Array.isArray(data.users)||data.users.length>MAX)throw Error('invalid data');
    if(data.users.some(x=>!Array.isArray(x)||x.length!==2||typeof x[0]!=='string'||typeof x[1]!=='string'||!x[0]||!x[1]||x[0].length>128||x[1].length>96))throw Error('invalid entries');
    enabled=data.enabled;list=new Map(data.users);
   }
  }catch{enabled=true;list=new Map();writable=false;}
  ready=true;
 }
 function commit(nextState,nextList){
  if(!ready||!writable)throw Error('trafficStorage');
  if(nextList.size>MAX)throw Error('trafficFull');
  try{world.setDynamicProperty(STORE,JSON.stringify({enabled:nextState,users:[...nextList]}));}catch{throw Error('trafficStorage');}
  enabled=nextState;list=nextList;onChange();
 }
 function canUse(p){return ready&&valid(p)&&(!enabled||op(p)||list.has(p.id));}
 function canOpen(p,owner){return canUse(p)&&(enabled||owner===p.id||op(p));}
 function users(){return [...list].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name));}
 function online(){return [...world.getAllPlayers()].filter(valid);}
 function change(p,action,value){
  if(!op(p))throw Error('trafficOpOnly');
  if(!ready)throw Error('trafficStorage');
  if(action==='on'||action==='off'){const mode=action==='on';if(mode!==enabled)commit(mode,list);return [mode?'trafficModeOn':'trafficModeOff'];}
  if(action==='list')return ['trafficSummary',enabled?'trafficModeOn':'trafficModeOff', users().map(x=>x.name).join(', ')];
  const copy=new Map(list);
  if(action==='grant-id'||action==='add'){
   const pool=online().filter(v=>action==='grant-id'?v.id===value:norm(v.name)===norm(value));
   if(pool.length!==1)throw Error('trafficOnlineOnly');
   const v=pool[0];if(op(v))throw Error('trafficAlreadyOp');
   if(copy.has(v.id))throw Error('trafficExists');
   copy.set(v.id,v.name);commit(enabled,copy);return ['trafficGranted',v.name];
  }
  if(action==='revoke-id'||action==='remove'){
   if(!norm(value))throw Error('trafficNameNeeded');
   const active=new Map(online().map(v=>[v.id,v.name]));
   const found=[...copy].filter(([id,name])=>action==='revoke-id'?id===value:norm(active.get(id)??name)===norm(value));
   if(found.length!==1)throw Error('trafficNoMatch');
   const [id,name]=found[0];copy.delete(id);commit(enabled,copy);return ['trafficRevoked',active.get(id)??name];
  }
  throw Error('trafficInvalid');
 }
 function isAdministrator(p){return ready&&valid(p)&&(op(p)||list.has(p.id));}
 return {load,op,canUse,canOpen,isAdministrator,users,online,change,get enabled(){return enabled;}};
}
export function registerTrafficCommand(reg,{admin,paramType,status,originEntity,system,access,report,translate}){
 const en='ct:trafficadmin_action';
 reg.registerEnum(en,operations);
 reg.registerCommand({name:'ct:trafficadmin',description:'管理交通管理员权限：on 开启，off 关闭，add 添加，remove 移除，list 查看。 / Manage traffic cabinet access.',permissionLevel:admin,cheatsRequired:false,
 mandatoryParameters:[{name:en,type:paramType.Enum}],optionalParameters:[{name:'player',type:paramType.String}]},(source,op,name)=>{
  if(source.sourceType!==originEntity)return {status:status.Failure,message:'此命令只能由游戏内的 OP 执行。 / In-game operators only.'};
  const p=source.sourceEntity;
  if(!access.op(p))return {status:status.Failure,message:'此命令只能由游戏内的 OP 执行。 / In-game operators only.'};
  if(!operations.includes(op)||(['add','remove'].includes(op)&&!norm(name)))return {status:status.Failure,message:'请输入完整玩家名，名字有空格时请加双引号。 / Quote player names containing spaces.'};
  system.run(()=>{
   try{report(p,access.change(p,op,name));}catch(e){report(p,[e?.message??'trafficInvalid']);}
  });
  return {status:status.Success};
 });
}


