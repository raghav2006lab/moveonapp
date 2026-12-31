import {Inject, Injectable, Logger, OnModuleInit, OnModuleDestroy} from '@nestjs/common';
import {Pool} from 'pg';
import {PG_POOL} from './db/db.module';
import {withTransaction} from './db/tx';
import {TrialDispatch} from './instant';
import {normalizePhone,trialDrivers} from './modules/auth/auth.service';

type Event={key:string;recipient:string;message:string};
export function notices(d:TrialDispatch,now:number,passenger:string):Event[]{
  d.run(false,{action:'status'},now);
  const t=d.state.trip;
  if(!t)return [];
  const events:Event[]=[];
  const add=(recipient:string,key:string,message:string)=>{
    events.push({recipient,key:t.id+'-'+key+'-'+recipient,message});
  };
  if(t.phase==='waiting'){
    add(passenger,'waiting','Searching for your test ride.');
    for(const id of Object.keys(d.state.drivers??{})){
      if(d.run(true,{action:'status'},now,id).trip)
        add(id,'offer','A test pickup is available. Open Driver to respond.');
    }
  }else if(t.assigned){
    add(passenger,t.phase,'Ride status changed. Open MoveOn for details.');
    const last=t.messages?.[t.messages.length-1];
    if(last && ['accepted','riding'].includes(t.phase))
      add(last.actor==='driver'?passenger:t.assigned,'chat-'+last.at,'You have a new trip message.');
  }
  return events;
}

@Injectable()
export class TrialWorker implements OnModuleInit,OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private running=false;
  constructor(@Inject(PG_POOL) private db:Pool){}
  onModuleInit(){
    if(process.env.NODE_ENV==='test'||process.env.MOVEON_TRIAL_WORKER==='off')return;
    this.timer=setInterval(()=>void this.tick().catch(()=>Logger.warn('Test dispatch tick failed')),10000);
    this.timer.unref();
  }
  onModuleDestroy(){clearInterval(this.timer);}
  async tick(){
    if(this.running)return;
    this.running=true;
    try{
      const access=process.env.MOVEON_UAT_EXPO_TOKEN;
      const events=await withTransaction(this.db,async c=>{
        const lock=await c.query('SELECT state FROM instant_trial WHERE id=1 FOR UPDATE SKIP LOCKED');
        if(!lock.rowCount)return [];
        const state=lock.rows[0].state;
        if(!state.trip&&!state.plans?.length&&!Object.keys(state.drivers??{}).length)return [];
        const before=JSON.stringify(state);
        const passenger=normalizePhone(process.env.MOVEON_OTP_TEST_PHONE);
        const users=await c.query('SELECT id,phone FROM users WHERE phone=ANY($1::text[]) AND NOT flagged_duplicate',[[passenger,...trialDrivers()]]);
        const rider=users.rows.find(r=>r.phone===passenger);
        if(!rider)return [];
        const ids=new Set(users.rows.map(r=>r.id));
        const virtual='sim:'+rider.id;
        if(state.driverProfiles?.[virtual])ids.add(virtual);
        for(const id of Object.keys(state.drivers??{}))if(!ids.has(id))delete state.drivers[id];
        const pending=notices(new TrialDispatch(state),Date.now(),rider.id)
          .filter(e=>access && e.recipient!==virtual && ids.has(e.recipient) && !state.sent?.includes(e.key));
        if(pending.length)state.sent=[...pending.map(e=>e.key),...(state.sent??[])].slice(0,80);
        if(before!==JSON.stringify(state))await c.query('UPDATE instant_trial SET state=$1::jsonb WHERE id=1',[JSON.stringify(state)]);
        return pending;
      });
      for(const event of events){
        try{
          const devices=await this.db.query("SELECT token FROM push_devices WHERE user_id=$1 AND registered>now()-interval '30 days' ORDER BY registered DESC LIMIT 5",[event.recipient]);
          if(!devices.rowCount)continue;
          const r=await fetch('https://exp.host/--/api/v2/push/send',{
            method:'POST',signal:AbortSignal.timeout(6000),
            headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
            body:JSON.stringify(devices.rows.map(x=>({to:x.token,title:'MoveOn preview',body:event.message,ttl:30,channelId:'rides',sound:'default'})))
          });
          if(!r.ok || !(await r.json() as any).data?.every((x:any)=>x.status==='ok'))throw Error();
        }catch{
          Logger.warn('Test push failed');
          await this.db.query("UPDATE instant_trial SET state=jsonb_set(state,'{sent}',(state->'sent')-$1::text) WHERE id=1 AND state ? 'sent'",[event.key]);
        }
      }
    }finally{this.running=false;}
  }
}
