import { Module } from '@nestjs/common';
import { InMemoryRealtimeBus, REALTIME_BUS } from './realtime.bus';

@Module({
  providers: [{ provide: REALTIME_BUS, useClass: InMemoryRealtimeBus }],
  exports: [REALTIME_BUS],
})
export class RealtimeModule {}
