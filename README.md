# freelancehunt-bot

Telegram-бот, який кожні 10 хвилин (через GitHub Actions) перевіряє нові відкриті проєкти на Freelancehunt і надсилає ті, що підходять під фільтр. Node.js 18+, без залежностей.

## Як працює

1. `GET https://api.freelancehunt.com/v2/projects` (перші `MAX_PAGES` сторінок, по 10 проєктів).
2. Пропускає проєкти не в статусі «Прийом ставок» (id 11).
3. Фільтр: збіг за `SKILL_IDS` **або** ключовими словами в назві/описі (без регістру). Обидва списки — у [config.js](config.js).
4. Надсилає в Telegram: назва, бюджет, к-сть ставок, опис (до 300 символів), посилання.
5. Зберігає ID у `seen.json` (останні 500); workflow комітить файл назад у репо.

Перший запуск (порожній `seen.json`) лише запам'ятовує поточні проєкти без розсилки — див. `SILENT_FIRST_RUN`.

## Налаштування

1. Створіть репозиторій на GitHub і запуште вміст цієї папки.
2. **Settings → Secrets and variables → Actions → New repository secret**:
   - `FH_TOKEN` — токен API з https://freelancehunt.com/my/api
   - `TG_BOT_TOKEN` — токен бота від @BotFather
   - `TG_CHAT_ID` — ID чату (напишіть боту, потім відкрийте `https://api.telegram.org/bot<TOKEN>/getUpdates` і візьміть `chat.id`)
3. **Settings → Actions → General → Workflow permissions** → *Read and write permissions* (щоб workflow міг комітити `seen.json`).
4. **Actions → Check Freelancehunt projects → Run workflow** — ручний запуск для перевірки.

> GitHub може запускати `schedule` із затримкою в кілька хвилин і вимикає розклад у репо без активності 60 днів (комітів `seen.json` зазвичай достатньо).

## Локальна перевірка

```bash
FH_TOKEN=... node index.js --dry-run
```

`--dry-run` друкує повідомлення в консоль, нічого не надсилає і не змінює `seen.json`.
