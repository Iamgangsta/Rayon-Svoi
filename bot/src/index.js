import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { createServer } from "node:http";
import { createHash } from "node:crypto";

const token = process.env.BOT_TOKEN;
const miniAppUrl = process.env.MINI_APP_URL?.trim();
const publicUrl = (process.env.WEBHOOK_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/$/, "");

if (!token) {
  console.error("BOT_TOKEN is required. Add it to the bot service environment.");
  process.exit(1);
}

if (miniAppUrl && !miniAppUrl.startsWith("https://")) {
  console.error("MINI_APP_URL must be an HTTPS URL.");
  process.exit(1);
}

if (!publicUrl.startsWith("https://")) {
  console.error("WEBHOOK_URL or RENDER_EXTERNAL_URL must be an HTTPS URL.");
  process.exit(1);
}

const bot = new Bot(token);
// Stable secret derived from the bot token; it is never exposed in logs.
const webhookSecret = createHash("sha256").update(`rayon-svoi-webhook:${token}`).digest("hex");
const webhookPath = `/telegram/${webhookSecret}`;
const webhookUrl = `${publicUrl}${webhookPath}`;
const handleUpdate = webhookCallback(bot, "http", { secretToken: webhookSecret });

const welcomeText = `🏙 РАЙОН: СВОИ

Добро пожаловать в игру, где ты сам создаёшь и развиваешь свой район!

Строй здания, собирай банду, соревнуйся с другими игроками, развивай свою территорию и зарабатывай.

Здесь всё зависит от тебя!

Готов построить свой район? 🤝`;

function gameKeyboard() {
  if (miniAppUrl) {
    return new InlineKeyboard().webApp("🏙 ИГРАТЬ", miniAppUrl);
  }

  return new InlineKeyboard().text("🏙 ИГРАТЬ", "game_not_configured");
}

bot.command("start", async (ctx) => {
  await ctx.reply(welcomeText, {
    reply_markup: gameKeyboard(),
    link_preview_options: { is_disabled: true }
  });
});

bot.command("help", async (ctx) => {
  await ctx.reply(
    "🏙 РАЙОН: СВОИ\\n\\nНажми «🏙 ИГРАТЬ», чтобы открыть игру. Если игра ещё не подключена, кнопка сообщит об этом."
  );
});

bot.callbackQuery("game_not_configured", async (ctx) => {
  await ctx.answerCallbackQuery({
    text: "Игра пока подключается. Попробуй немного позже.",
    show_alert: true
  });
});

bot.catch((error) => {
  console.error("Telegram bot update error:", error);
});

async function configureTelegram() {
  if (miniAppUrl) {
    await bot.api.setChatMenuButton({
      menu_button: {
        type: "web_app",
        text: "🏙 ИГРАТЬ",
        web_app: { url: miniAppUrl }
      }
    });
  } else {
    console.log("MINI_APP_URL is not set; Telegram menu button was not changed.");
  }

  await bot.api.setMyCommands([
    { command: "start", description: "Запустить игру" },
    { command: "help", description: "Помощь" }
  ]);

  await bot.api.setWebhook(webhookUrl, {
    secret_token: webhookSecret,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: false
  });
  console.log("Telegram webhook configured.");
}

const healthServer = createServer(async (request, response) => {
  if (request.url === "/health" && request.method === "GET") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", service: "rayon-svoi-telegram-bot" }));
    return;
  }

  if (request.url === webhookPath && request.method === "POST") {
    try {
      await handleUpdate(request, response);
    } catch (error) {
      console.error("Webhook request failed:", error);
      if (!response.headersSent) {
        response.writeHead(500);
        response.end("Webhook processing failed");
      }
    }
    return;
  }

  response.writeHead(404, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: "not_found" }));
});

async function start() {
  const port = Number(process.env.PORT || 10000);
  await new Promise((resolve, reject) => {
    healthServer.once("error", reject);
    healthServer.listen(port, "0.0.0.0", resolve);
  });
  console.log(`HTTP server listening on port ${port}`);

  await configureTelegram();
  console.log("РАЙОН: СВОИ Telegram bot is running in webhook mode.");
}

async function shutdown(signal) {
  console.log(`Received ${signal}; closing HTTP server...`);
  healthServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

start().catch((error) => {
  console.error("Failed to start Telegram bot:", error);
  process.exit(1);
});
