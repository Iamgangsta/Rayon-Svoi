/**
 * Registers the Telegram Mini App as the bot's persistent menu button.
 * This lets players launch the game from the bot chat with Telegram initData.
 */
export async function configureBotMenu(botToken: string): Promise<void> {
  if (!botToken) return;

  const response = await fetch(`https://api.telegram.org/bot${botToken}/setChatMenuButton`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      menu_button: {
        type: 'web_app',
        text: 'Играть',
        web_app: { url: 'https://rayon-svoi-client-qo50.onrender.com' },
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const result = (await response.json().catch(() => null)) as
    | { ok?: boolean; description?: string }
    | null;
  if (!response.ok || !result?.ok) {
    throw new Error(result?.description || `Telegram Bot API HTTP ${response.status}`);
  }
}
