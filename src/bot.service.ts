import {
    Injectable,
    Logger,
    NotFoundException,
    OnModuleInit,
} from '@nestjs/common';
import { Telegraf, Context } from 'telegraf';
import { PrismaService } from './prisma/prisma.service';
import fetch from 'node-fetch';
import { registerUserHandlers } from './handlers/user.handlers';
import { registerAdminHandlers } from './handlers/admin.handlers';

@Injectable()
export class BotService implements OnModuleInit {
    private readonly logger = new Logger(BotService.name);
    private bots: Map<string, Telegraf<Context>> = new Map();

    constructor(private readonly prisma: PrismaService) { }

    async onModuleInit() {
        const botModel = await this.prisma.botModel.findUnique({
            where: { name: 'course_saller bot' },
        });

        if (!botModel) {
            throw new NotFoundException('❌ Bot modeli topilmadi');
        }

        const userBots = await this.prisma.userBot.findMany({
            where: { botModelId: botModel.id, isActive: true },
        });

        await Promise.all(
            userBots.map(async (userBot) => {
                if (this.bots.has(userBot.botToken)) {
                    this.logger.warn(`⚠️ Bot allaqachon ishga tushgan: ${userBot.botToken}`);
                    return;
                }
                try {
                    await this.setupBot(userBot.botToken, userBot.userId, userBot.id);
                } catch (err) {
                    this.logger.warn(`❌ Token ishlamadi (${userBot.botToken}): ${err.message}`);
                    await this.prisma.botTokenLog.create({
                        data: {
                            botToken: userBot.botToken,
                            isValid: false,
                            userId: userBot.userId,
                            invalidReason: err.message,
                        },
                    });
                }
            }),
        );

        this.logger.log(`🔄 Jami ishga tushgan botlar: ${this.bots.size}`);
    }

    async startBot(token: string, userId: number, chatId: number) {
        if (this.bots.has(token)) {
            this.logger.warn(`⚠️ Bot allaqachon ishlayapti: ${token}`);
            return;
        }

        const existingLog = await this.prisma.botTokenLog.findFirst({
            where: { botToken: token },
        });

        if (!existingLog) {
            await this.prisma.botTokenLog.create({
                data: { botToken: token, isValid: true, userId },
            });
        }

        try {
            await this.setupBot(token, userId, chatId);
            this.logger.log('✅ Yangi bot token ishga tushdi');
        } catch (err) {
            throw new NotFoundException('Bot token xato yoki bloklangan!');
        }
    }

    private async setupBot(token: string, userId: number, chatId: number, userBotId?: number) {
        const bot = new Telegraf(token);
        bot.catch(async (err) => {
            this.logger.error(`Polling error: ${err}`);
            try {
                await bot.stop();
                this.logger.warn(`♻️ ${token} qayta ishga tushmoqda...`);
                await bot.launch();
            } catch (e) {
                this.logger.error(`Botni qayta ishga tushirishda xato: ${e}`);
            }
        });

        this.bots.set(token, bot);

        const createAdmin = this.prisma.telegramUser.create({
            data: {
                username: `admin_${chatId}`,
                telegramId: chatId,
                role: 'ADMIN'
            }
        })
        // Botni tekshirish
        const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
        const data = await res.json();
        if (!data.ok) {
            throw new NotFoundException('Bot token xato yoki bloklangan!');
        }

        this.logger.log(`🤖 ${data.result.username} BOT ishga tushirish jarayonida`);

        bot.start(async (ctx) => {
            const user = ctx.from!;
            const tgUser = await this.prisma.telegramUser.upsert({
                where: { telegramId: user.id },
                update: {
                    fullName: user.first_name,
                    username: user.username,
                },
                create: {
                    telegramId: user.id,
                    fullName: user.first_name,
                    username: user.username,
                    role: 'USER',
                },
            });

            if (tgUser.role === 'ADMIN') {
                // 🔑 Admin menyusi
                await ctx.reply("⚙️ Admin panelga xush kelibsiz!", {
                    reply_markup: {
                        keyboard: [
                            [{ text: '👥 Foydalanuvchilar ro\'yxati' }],
                            [{ text: '📚 Kurs qo\'shish' }, { text: '📼 Video qo\'shish' }],
                            [{ text: '📦 Buyurtmalar' }],
                            [{ text: '⬅️ Chiqish' }],
                        ],
                        resize_keyboard: true,
                    },
                });
            } else {
                // 👤 Oddiy foydalanuvchi menyusi
                await ctx.reply(`👋 Salom, ${user.first_name}!`, {
                    reply_markup: {
                        keyboard: [
                            [{ text: '📚 Kurslar ro‘yxati' }],
                            [{ text: '🛒 Mening buyurtmalarim' }],
                        ],
                        resize_keyboard: true,
                    },
                });
            }
        });


        // User va Admin handlerlarni ulash
        registerUserHandlers(bot, this.prisma);
        registerAdminHandlers(bot, this.prisma);

        // Botni ishga tushirish
        await bot.launch();
        this.logger.log(`✅ ${token} BOT ishga tushdi`);

        if (userBotId) {
            await this.prisma.userBot.update({
                where: { id: userBotId },
                data: { status: 'ACTIVE' },
            });
        }
    }
}
