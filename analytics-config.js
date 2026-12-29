// Настройки аналитики игры «Кирпич, который научился летать».
// Это обычный JS-объект (без комментариев внутри), его же читает analytics/server.mjs.
//
// Боевой режим: игра отправляет события на отдельный сайт-панель
//   https://kirpich.zakenl2valakas.xyz  (VPS, systemd-сервис kirpich-analytics + Cloudflare Tunnel).
// Адрес приёма: POST https://kirpich.zakenl2valakas.xyz/collect?k=<ingestKey>.
// Сам сайт и выгрузки закрыты паролем администратора (он хранится только на сервере в kirpich.env).
//
// Резервный режим — Telegram-бот: node analytics/telegram-setup.mjs --token <токен>.
// allowAutomation — служебный флаг для автотестов (в обычной игре всегда false).
window.KIRPICH_ANALYTICS_CONFIG = {
  "enabled": true,
  "transport": "webhook",
  "endpoint": "https://kirpich.zakenl2valakas.xyz/collect",
  "ingestKey": "k-9959598c98eef862ff705d9169663c851beb0894",
  "telegramBotToken": "",
  "telegramChatId": "",
  "telegramEvents": ["app_open", "game_over", "session_end"],
  "gameVersion": "1.7.0",
  "flushIntervalMs": 5000,
  "batchSize": 5,
  "maxQueue": 400,
  "allowAutomation": false
};
