// Keep saved IDs and the old removal flag. Only an installed alternate colour uses a hidden variant.
const defaults={"ct:lane_double":"white","ct:bicycle":"white","ct:bicycle_horizontal":"white","ct:lane_indicator":"white","ct:motor":"white","ct:motor_bus":"yellow","ct:motor_bus_horizontal":"yellow","ct:motor_horizontal":"white","ct:motor_left":"white","ct:motor_left_horizontal":"white","ct:motor_right":"white","ct:motor_right_horizontal":"white","ct:motor_round":"white","ct:motor_round_horizontal":"white","ct:motor_straight":"white","ct:motor_straight_horizontal":"white","ct:motor_uturn":"white","ct:motor_uturn_horizontal":"white","ct:mounted_bicycle":"white","ct:mounted_motor":"white","ct:mounted_motor_bus":"yellow","ct:mounted_pedestrian":"black","ct:pedestrian":"black","ct:rail_crossing":"white","ct:tram_signal":"white","ct:warning_beacon":"white"};
const aliases={"ct:lane_double":"ct:trim_lane_double","ct:bicycle":"ct:trim_bicycle","ct:bicycle_horizontal":"ct:trim_bicycle_horizontal","ct:lane_indicator":"ct:trim_lane_indicator","ct:motor":"ct:trim_motor","ct:motor_horizontal":"ct:trim_motor_horizontal","ct:motor_left":"ct:trim_motor_left","ct:motor_left_horizontal":"ct:trim_motor_left_horizontal","ct:motor_right":"ct:trim_motor_right","ct:motor_right_horizontal":"ct:trim_motor_right_horizontal","ct:motor_round":"ct:trim_motor_round","ct:motor_round_horizontal":"ct:trim_motor_round_horizontal","ct:motor_straight":"ct:trim_motor_straight","ct:motor_straight_horizontal":"ct:trim_motor_straight_horizontal","ct:motor_uturn":"ct:trim_motor_uturn","ct:motor_uturn_horizontal":"ct:trim_motor_uturn_horizontal","ct:mounted_bicycle":"ct:trim_mounted_bicycle","ct:mounted_motor":"ct:trim_mounted_motor","ct:mounted_pedestrian":"ct:trim_mounted_pedestrian","ct:pedestrian":"ct:trim_pedestrian","ct:rail_crossing":"ct:trim_rail_crossing","ct:tram_signal":"ct:trim_tram_signal","ct:warning_beacon":"ct:trim_warning_beacon"};
const original=new Map(Object.entries(aliases).map(([id,variant])=>[variant,id]));
export const frameKind=id=>original.get(id)??id;
export const lampType=block=>frameKind(block?.typeId);
export const frameItems={white:'ct:white_signal_frame',black:'ct:black_signal_frame',yellow:'ct:yellow_signal_frame'};
export const frameColors=new Map(Object.entries(frameItems).map(([color,id])=>[id,color]));
const REMOVED='ct:white_frame_removed',BUS='ct:bus_frame';
export const acceptsFrame=(id,color)=>!!defaults[id]&&(color==='white'||(color==='black'&&defaults[id]!=='yellow')||(color==='yellow'&&defaults[id]==='yellow'));
export function frameColor(perm){
 const raw=perm?.type?.id,id=frameKind(raw),base=defaults[id];
 if(!base)return undefined;
 if(base==='yellow')return perm.getState(BUS);
 if(id!==raw)return base==='white'?'black':'white';
 return perm.getState(REMOVED)?'none':base;
}
export function framed(P,id,states,color){
 const base=defaults[id];
 if(!base)return P.resolve(id,states);
 if(color!=='none'&&!acceptsFrame(id,color))throw Error('Invalid frame colour');
 if(base==='yellow')return P.resolve(id,{...states,[BUS]:color});
 if(color===base||color==='none')return P.resolve(id,{...states,[REMOVED]:color==='none'});
 const copy={...states};delete copy[REMOVED];
 return P.resolve(aliases[id],copy);
}
export function changeFrame(P,p,color){
 const id=frameKind(p.type.id);
 if(defaults[id]==='yellow')return p.withState(BUS,color);
 return framed(P,id,p.getAllStates(),color);
}
