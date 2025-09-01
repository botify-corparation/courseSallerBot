import { Telegraf, Context, Markup } from "telegraf";
import { PrismaService } from "../prisma/prisma.service";

const adminStates = new Map<number, any>();

export function registerAdminHandlers(bot: Telegraf<Context>, prisma: PrismaService) {
  const adminKeyboard = Markup.keyboard([
    ["👥 Foydalanuvchilar ro'yxati"],
    ["📚 Kurs qo'shish", "📼 Video qo'shish"],
    ["📦 Buyurtmalar"],
    ["⬅️ Chiqish"],
  ]).resize();

  // Admin panelga kirish
  bot.command("admin", async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;

    const tgUser = await prisma.telegramUser.findUnique({
      where: { telegramId: BigInt(userId) }
    });
    if (!tgUser || tgUser.role !== "ADMIN") {
      return ctx.reply("⛔ Siz admin emassiz");
    }

    await ctx.reply("🔧 Admin panelga xush kelibsiz", adminKeyboard);
  });

  // Tekst va video xabarlar uchun umumiy handler
  bot.on(["text", "video"], async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;

    const tgUser = await prisma.telegramUser.findUnique({
      where: { telegramId: BigInt(userId) }
    });
    if (!tgUser || tgUser.role !== "ADMIN") return;

    const state = adminStates.get(userId);
    const text = "text" in ctx.message ? ctx.message.text : undefined;

    // Admin paneldan chiqish
    if (text === "⬅️ Chiqish") {
      adminStates.delete(userId);
      return ctx.reply("⬅️ Admin paneldan chiqildi :admin panelga kirish uchun /start bosing", { reply_markup: { remove_keyboard: true } });
      
    }

    // 👥 Foydalanuvchilar ro'yxati
    if (text === "👥 Foydalanuvchilar ro'yxati") {
      const users = await prisma.telegramUser.findMany();
      if (!users.length) return ctx.reply("❌ Foydalanuvchilar mavjud emas");

      const message = users
        .map(u => `• ${u.fullName || "Noma'lum"} (ID: ${u.telegramId})`)
        .join("\n");
      return ctx.reply("👥 Foydalanuvchilar ro'yxati:\n\n" + message);
    }

    // 📚 Kurs qo'shish
    if (text === "📚 Kurs qo'shish") {
      adminStates.set(userId, { step: "add_course:title" });
      return ctx.reply("📚 Kurs nomini kiriting:");
    }

    if (state?.step === "add_course:title" && text) {
      const tgUser = await prisma.telegramUser.findUnique({
        where: { telegramId: BigInt(userId) }
      });
      if (!tgUser) return ctx.reply("❌ Siz ro‘yxatda yo‘qsiz");

      const course = await prisma.course.create({
        data: {
          title: text,
          price: 0,
          currency: "USD",
          status: "ACTIVE",
          createdById: tgUser.id   // 👈 qo‘shgan odamning idsi saqlanadi
        }
      });

      adminStates.delete(userId);
      return ctx.reply(`✅ Kurs yaratildi: ${course.title}`, adminKeyboard);
    }
    // 📼 Video qo'shish
    if (text === "📼 Video qo'shish") {
      const courses = await prisma.course.findMany({ where: { status: "ACTIVE" } });
      if (!courses.length) return ctx.reply("❌ Hozircha kurslar mavjud emas");

      const buttons = courses.map(c => [c.title]);
      adminStates.set(userId, { step: "select_course_for_video", data: { courses } });
      return ctx.reply("🎬 Qaysi kursga video qo'shmoqchisiz?", Markup.keyboard(buttons).resize().oneTime());
    }

    if (state?.step === "select_course_for_video" && text) {
      const selected = state.data.courses.find((c: any) => c.title === text);
      if (!selected) return ctx.reply("❌ Kurs topilmadi, qaytadan tanlang");

      adminStates.set(userId, { step: "add_video:upload", data: { courseId: selected.id } });
      return ctx.reply(`🎬 "${selected.title}" kursiga video yuboring:`, Markup.removeKeyboard());
    }

    if (state?.step === "add_video:upload" && "video" in ctx.message) {
      const { courseId } = state.data;
      const video = ctx.message.video;

      await prisma.video.create({
        data: { title: video.file_name || "Untitled", url: video.file_id, courseId }
      });

      adminStates.delete(userId);
      return ctx.reply(`🎬 Video qo'shildi: ${video.file_name || "Untitled"}`, adminKeyboard);
    }

    if (text === "📦 Buyurtmalar") {
      adminStates.set(userId, { step: "manage_orders" }); // ⬅️ shu qator qo‘shildi

      const orders = await prisma.userCourse.findMany({
        where: { isApproved: false },
        include: { course: { include: { videos: true } }, telegramUser: true },
        orderBy: { id: "desc" }
      });

      if (!orders.length) return ctx.reply("❌ Tasdiqlanmagan buyurtmalar mavjud emas");

      for (const o of orders) {
        let message = `📦 <b>Buyurtma #${o.id}</b>\n`;
        message += `👤 Foydalanuvchi: ${o.telegramUser!.fullName || "Noma'lum"}\n`;
        message += `📚 Kurs: <b>${o.course.title}</b>\n`;
        message += `💵 Narxi: ${o.course.isFree ? "Bepul" : o.course.price + " USD"}\n\n`;
        message += `🎬 Kursdagi videolar:\n`;
        message += o.course.videos.length
          ? o.course.videos.map((v, i) => `${i + 1}. ${v.title}`).join("\n")
          : "Videolar mavjud emas";

        const orderKeyboard = Markup.keyboard([
          [`✅ Tasdiqlash #${o.id}`, `❌ Bekor qilish #${o.id}`],
          ["⬅️ Chiqish"]
        ]).resize();

        await ctx.reply(message, orderKeyboard);
      }
    }



    // ✅ Buyurtmani tasdiqlash
    if (state?.step === "manage_orders" && text?.startsWith("✅ Tasdiqlash #")) {
      const orderId = BigInt(text.split("#")[1]);

      const order = await prisma.userCourse.findUnique({
        where: { id: orderId },
        include: { telegramUser: true, course: true }
      });
      if (!order || !order.telegramUser) return ctx.reply("❌ Buyurtma topilmadi");

      await prisma.userCourse.update({
        where: { id: orderId },
        data: { isApproved: true }
      });

      await ctx.reply(`✅ Buyurtma #${orderId} tasdiqlandi`, adminKeyboard);

      // 📩 Foydalanuvchiga xabar yuborish
      await ctx.telegram.sendMessage(
        Number(order.telegramUser.telegramId),
        `🎉 Sizning <b>${order.course.title}</b> kursiga buyurtmangiz tasdiqlandi!\nEndi kursdan foydalanishingiz mumkin ✅`,
        { parse_mode: "HTML" }
      );
    }

    // ❌ Buyurtmani bekor qilish
    if (state?.step === "manage_orders" && text?.startsWith("❌ Bekor qilish #")) {
      const orderId = BigInt(text.split("#")[1]);

      const order = await prisma.userCourse.findUnique({
        where: { id: orderId },
        include: { telegramUser: true, course: true }
      });
      if (!order || !order.telegramUser) return ctx.reply("❌ Buyurtma topilmadi");

      await prisma.userCourse.delete({ where: { id: orderId } });

      await ctx.reply(`❌ Buyurtma #${orderId} bekor qilindi`, adminKeyboard);

      // 📩 Foydalanuvchiga xabar yuborish
      await ctx.telegram.sendMessage(
        Number(order.telegramUser.telegramId),
        `❌ Afsuski, sizning <b>${order.course.title}</b> kursiga buyurtmangiz bekor qilindi.`,
        { parse_mode: "HTML" }
      );
    }
  });
}
