import { Context } from 'telegraf';
import { PrismaService } from '../prisma/prisma.service';

export function registerUserHandlers(bot, prisma: PrismaService) {
  // Narx formatlash funksiyasi
  const formatPrice = (price: number, currency: string = 'so‘m') =>
    Number(price).toLocaleString('uz-UZ', { maximumFractionDigits: 0 }) + ` ${currency}`;

  // 📚 Kurslar ro‘yxati
  bot.hears('📚 Kurslar ro‘yxati', async (ctx: Context) => {
    try {
      const courses = await prisma.course.findMany({ where: { status: 'ACTIVE' } });
      if (!courses.length) return ctx.reply('❌ Hozirda faol kurslar mavjud emas.');

      const courseList = courses
        .map(c => `- <b>${c.title}</b> (${c.isFree ? 'Bepul' : formatPrice(Number(c.price))})`)
        .join('\n');

      await ctx.reply(`📚 <b>Faol kurslar:</b>\n\n${courseList}`, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: courses.map(c => [
            { text: `📖 ${c.title}`, callback_data: `course_view:${c.id}` }
          ])
        }
      });
    } catch (err) {
      console.error(err);
      await ctx.reply('⚠️ Xatolik yuz berdi.');
    }
  });

  // 🛒 Mening buyurtmalarim
  bot.hears('🛒 Mening buyurtmalarim', async (ctx: Context) => {
    try {
      const tgUser = await prisma.telegramUser.findUnique({ where: { telegramId: ctx.from!.id } });
      if (!tgUser) return ctx.reply('❌ Siz ro‘yxatdan o‘tmagansiz.');

      const myCourses = await prisma.userCourse.findMany({
        where: { telegramUserId: tgUser.id, isApproved: true },
        include: { course: true },
      });
      if (!myCourses.length) return ctx.reply('❌ Siz hali hech qanday kurs sotib olmadingiz.');

      await ctx.reply('🛒 <b>Sizning kurslaringiz:</b>', { parse_mode: 'HTML' });
      for (const uc of myCourses) {
        await ctx.reply(
          `✅ <b>${uc.course.title}</b> (${formatPrice(Number(uc.course.price))})`,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[
                { text: '🎬 Videolarni ko‘rish', callback_data: `mycourse:${uc.course.id}` }
              ]]
            }
          }
        );
      }
    } catch (err) {
      console.error(err);
      await ctx.reply('⚠️ Xatolik yuz berdi.');
    }
  });

  // Callback querylar
  bot.on('callback_query', async (ctx) => {
    try {
      const data = ctx.callbackQuery?.data;
      if (!data) return;

      const tgUser = await prisma.telegramUser.findUnique({ where: { telegramId: ctx.from!.id } });
      if (!tgUser) return ctx.reply('❌ Siz ro‘yxatdan o‘tmagansiz.');

      // Kurs tafsiloti
      if (data.startsWith('course_view:')) {
        const courseId = parseInt(data.split(':')[1]);
        const course = await prisma.course.findUnique({
          where: { id: courseId },
          include: { videos: { orderBy: { id: 'asc' } } }
        });
        if (!course) return ctx.reply('❌ Kurs topilmadi.');

        let text = `📖 <b>${course.title}</b>\n💵 Narxi: ${course.isFree ? 'Bepul' : formatPrice(Number(course.price))}\n\n`;

        if (course.isFree) {
          text += `🎬 Videolar soni: ${course.videos.length}`;
          await ctx.reply(text, { parse_mode: 'HTML' });
          for (const v of course.videos) {
            if (v.url.startsWith('https://youtu')) {
              await ctx.reply(`🎬 <b>${v.title}</b>\n📺 YouTube video: ${v.url}`, { parse_mode: 'HTML' });
            } else {
              await ctx.replyWithVideo(v.url, { caption: `🎬 ${v.title}` });
            }
          }
        } else {
          text += `🎬 2 ta demo video bepul, qolganlari sotib olingandan keyin ochiladi.`;
          await ctx.reply(text, { parse_mode: 'HTML' });

          const demoVideos = course.videos.slice(0, 2);
          for (const v of demoVideos) {
            if (v.url.startsWith('https://youtu')) {
              await ctx.reply(`🎬 <b>${v.title}</b>\n📺 YouTube video: ${v.url}`, { parse_mode: 'HTML' });
            } else {
              await ctx.replyWithVideo(v.url, { caption: `🎬 Demo: ${v.title}` });
            }
          }

          await ctx.reply('📦 To‘liq kursni olish uchun sotib oling 👇', {
            reply_markup: {
              inline_keyboard: [
                [{ text: '🛒 Sotib olish', callback_data: `buy_course:${course.id}` }],
              ]
            }
          });
        }
      }

      // Sotib olish
      if (data.startsWith('buy_course:')) {
        const courseId = parseInt(data.split(':')[1]);

        const course = await prisma.course.findUnique({
          where: { id: courseId },
          include: { createdBy: true } // kursni yaratgan adminni olish
        });
        if (!course) return ctx.reply('❌ Kurs topilmadi.');
        if (course.isFree) return ctx.reply('⚠️ Bu kurs bepul. Videolarni bevosita ko‘rishingiz mumkin.');

        const exists = await prisma.userCourse.findFirst({
          where: { telegramUserId: tgUser.id, courseId }
        });
        if (exists) {
          return ctx.reply(
            exists.isApproved
              ? '✅ Kurs allaqachon sotib olingan.'
              : '⌛ Buyurtma admin tasdiqlashida.'
          );
        }

        // Buyurtmani yaratish
        await prisma.userCourse.create({
          data: {
            telegramUserId: tgUser.id,
            courseId,
            isApproved: false
          }
        });

        // Adminni aniqlash
        let adminContact = 'admin bilan bog‘laning';
        if (course.createdBy) {
          adminContact = course.createdBy.username
            ? `@${course.createdBy.username}`
            : (course.createdBy.fullName || 'Admin');
        }

        await ctx.reply(
          `✅ Buyurtma qabul qilindi.\n\n💳 To‘lov bo‘yicha ${adminContact} bilan bog‘laning.\n⌛ Admin tasdiqlaganidan keyin kurs ochiladi.`
        );
      }

      // Mening kurslarim videolari
      if (data.startsWith('mycourse:')) {
        const courseId = parseInt(data.split(':')[1]);
        const course = await prisma.course.findUnique({
          where: { id: courseId },
          include: { videos: { orderBy: { id: 'asc' } } }
        });
        if (!course) return ctx.reply('❌ Kurs topilmadi.');
        if (!course.videos.length) return ctx.reply('❌ Bu kursda hali video mavjud emas.');

        await ctx.reply(`🎬 <b>${course.title}</b> kursidagi videolar:`, {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: course.videos.map(v => [{ text: v.title, callback_data: `watch_video:${v.id}` }])
          }
        });
      }

      // Video ko‘rish
      if (data.startsWith('watch_video:')) {
        const videoId = parseInt(data.split(':')[1]);
        const video = await prisma.video.findUnique({ where: { id: videoId }, include: { course: true } });
        if (!video) return ctx.reply('❌ Video topilmadi.');

        // Foydalanuvchi kursni sotib olganini tekshirish
        if (!video.course.isFree) {
          const uc = await prisma.userCourse.findFirst({ where: { telegramUserId: tgUser.id, courseId: video.courseId } });
          const allVideos = await prisma.video.findMany({ where: { courseId: video.courseId }, orderBy: { id: 'asc' } });
          const index = allVideos.findIndex(v => v.id === video.id);

          if (index >= 2 && (!uc || !uc.isApproved)) {
            return ctx.reply('⚠️ Ushbu videoni ko‘rish uchun kursni sotib olishingiz kerak.');
          }
        }

        // YouTube linkini matn sifatida chiqarish
        if (video.url.startsWith('https://youtu')) {
          return ctx.reply(`🎬 <b>${video.title}</b>\n📺 YouTube video: ${video.url}`, { parse_mode: 'HTML' });
        }

        // Baza ichidagi video (.mp4)
        try {
          await ctx.replyWithVideo(video.url, { caption: `🎬 ${video.title}` });
        } catch (err) {
          console.error(err);
          await ctx.reply('⚠️ Videoni jo‘natishda xatolik yuz berdi.');
        }
      }

      // Ortga
      if (data === 'back_to_courses') {
        ctx.deleteMessage();
        bot.emit('text', { ...ctx, message: { text: '📚 Kurslar ro‘yxati' } });
      }

    } catch (err) {
      console.error(err);
      await ctx.reply('⚠️ Xatolik yuz berdi.');
    }
  });
}
