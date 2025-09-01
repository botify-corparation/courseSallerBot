import { Controller } from "@nestjs/common";
import { BotService } from "./bot.service";
import { EventPattern, Payload } from "@nestjs/microservices";

@Controller('course-sotuv-bot')
export class BotController{
    constructor(private readonly botService:BotService){}
    @EventPattern('start_course_saller_bot')
    async handleStartObserverBot(@Payload() data:{token: string, userId: number,chatId: number}){
        await this.botService.startBot(data.token, data.userId, data.chatId)
    }
}