import { Module } from '@nestjs/common';
import { CentinelaStoreService } from './centinela.store';
import { CentinelaGateway } from './centinela.gateway';
import { CentinelaController } from './centinela.controller';

@Module({
  controllers: [CentinelaController],
  providers: [CentinelaStoreService, CentinelaGateway],
})
export class AppModule {}
