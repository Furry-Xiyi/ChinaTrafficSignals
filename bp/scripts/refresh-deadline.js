// Phase lengths and countdowns are integral seconds. Flash transitions are half-second.
export function ordinaryDeadline(tick,f,plan,timed,special){
 if(special||!plan.valid||!timed.running||timed.powerOff||!f.phase)return tick+5;
 const duration=f.phase[f.segment]*20;
 if(!Number.isInteger(duration)||!Number.isInteger(f.elapsed)||duration<=f.elapsed)return tick+5;
 const remaining=duration-f.elapsed;
 const leftGreen=(f.segment==='green'?f.phase.green:0)*20+f.phase.yellow*20-f.elapsed;
 const flash=(f.segment==='green'&&remaining<=60)||((f.segment==='green'||f.segment==='yellow')&&leftGreen<=200);
 const quantum=flash?10:20;
 return tick+Math.max(1,Math.min(remaining,quantum-f.elapsed%quantum));
}
export function canSkipOrdinary(tick,c,prior,powerEpoch,delay,coordinated){
 return !!prior?.ready&&prior.nextRefresh>tick&&prior.powerEpoch===powerEpoch&&prior.start===c.start&&prior.running===c.running&&prior.off===c.powerOff&&prior.flash===c.flashYellow&&!delay&&!coordinated;
}
