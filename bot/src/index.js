import { Bot, InlineKeyboard } from "grammy";
import { createServer } from "node:http";

const token = process.env.BOT_TOKEN;
const miniAppUrl = process.env.MINI_APP_URL?.trim();

if (!token) {
  console.error("BOT_TOKEN is required. Add it to the bot service environment.");
  process.exit(1);
}

if (miniAppUrl && !miniAppUrl.startsWith("https://")) {
  console.error("MINI_APP_URL must be an HTTPS URL.");
  process.exit(1);
}

const bot = new Bot(token);

// Render Web Service health endpoint. Telegram updates are received via long polling.
const healthServer = createServer((request, response) => {
  if (request.url === "/health" && request.method === "GET") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", service: "rayon-svoi-telegram-bot" }));
    return;
  }
  response.writeHead(404, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: "not_found" }));
});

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
    "🏙 РАЙОН: СВОИ\n\nНажми «🏙 ИГРАТЬ», чтобы открыть игру. Если игра ещё не подключена, кнопка сообщит об этом."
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

async function configureMenuButton() {
  if (!miniAppUrl) {
    console.log("MINI_APP_URL is not set; Telegram menu button was not changed.");
    return;
  }

  await bot.api.setChatMenuButton({
    menu_button: {
      type: "web_app",
      text: "🏙 ИГРАТЬ",
      web_app: { url: miniAppUrl }
    }
  });
}

async function start() {
  const port = Number(process.env.PORT || 10000);
  healthServer.listen(port, "0.0.0.0", () => {
    console.log(`Health server listening on port ${port}`);
  });
  await configureMenuButton();
  await bot.api.setMyCommands([
    { command: "start", description: "Запустить игру" },
    { command: "help", description: "Помощь" }
  ]);

  console.log("РАЙОН: СВОИ Telegram bot is starting...");
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Bot started: @${botInfo.username}`);
    }
  });
}

async function shutdown(signal) {
  console.log(`Received ${signal}; stopping bot...`);
  await bot.stop();
  healthServer.close(() => process.exit(0));
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

start().catch((error) => {
  console.error("Failed to start Telegram bot:", error);
  process.exit(1);
});
