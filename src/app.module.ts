import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { BotController } from './bot.controller';
import { BotService } from './bot.service';
import { PrismaModule } from './prisma/prisma.module';
import { registerAdminHandlers } from './handlers/admin.handlers';

@Module({
  imports: [PrismaModule,],
  controllers: [AppController,BotController],
  providers: [BotService],
})
export class AppModule {}
