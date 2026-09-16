# OpenSea Discord Monitor Bot (Cloudflare Workers + Hono + KV)

Бессерверный бот на **Cloudflare Workers** (TypeScript, Bun, Hono, Cloudflare KV) для непрерывного мониторинга NFT-коллекций на OpenSea:
* ⏱️ **Cron каждую минуту (`* * * * *`)**: опрос OpenSea API v2 (стадии минта SeaDrop, даты старта/конца, цены, общий supply, статус `is_minting`).
* 📦 **Cloudflare KV**: постоянное хранение последнего снимка и таймстампов между перезапусками.
* 🛡️ **Защита от спама**: изменения `total_supply` сохраняются в KV для `/status`, но не спамят в чат каждую минуту; критические алерты отправляются только при сдвигах дат, смене фаз минта, цен или Sold Out.
* 🚨 **Алерты в тред Discord**: отправка форматированных Embeds с нативными тегами времени Discord (`<t:unix:F>`, `<t:unix:R>`). Встроена **авторазархивация тредов** (код ошибки 50083).
* ⚠️ **Обратная связь при сбоях (Alert on Failure & Auto-Recovery)**: при возникновении ошибки парсинга (429 Rate Limit, 401/403, 5xx, тайм-аут) бот отправляет в тред информативное сообщение о причине сбоя (с защитой от повторного спама каждую минуту) и автоматически сообщает о восстановлении работы (`Recovery Alert`), когда OpenSea снова отвечает.
* ⚡ **Slash-команда `/status`**: обработка Discord HTTP Interactions через Hono с проверкой Ed25519-подписей (не требует тяжелого постоянного WebSocket-соединения).

---

## 🛠️ Стек технологий

* **Runtime:** Cloudflare Workers (Serverless)
* **Package Manager / Runner:** [Bun](https://bun.sh)
* **Web Framework:** [Hono](https://hono.dev)
* **Storage:** Cloudflare KV (`MONITOR_KV`)
* **Security:** `discord-interactions` (Ed25519)
* **API:** OpenSea v2 API (Drops, Collections, Stats)

---

## 📁 Структура проекта

```
om/
├── src/
│   ├── index.ts              # Hono приложение, /interactions, cron handler
│   ├── types.ts              # Типизация Env, DropStage, Snapshot, DiffItem
│   ├── opensea.ts            # Клиент OpenSea v2 (SeaDrop, метаданные, статистика)
│   ├── comparator.ts         # Движок сравнения снапшотов с защитой от ложных диффов и спама
│   ├── formatters.ts         # Генератор Discord Embeds и тегов времени
│   └── discord.ts            # Проверка Ed25519, REST API отправки и авторазархивация
├── scripts/
│   └── register-commands.ts  # Регистрация Slash-команд в Discord (Guild / Global)
├── test/
│   ├── comparator.test.ts    # Тесты логики diff и фильтрации спама
│   └── formatters.test.ts    # Тесты конвертации цен и дат
├── wrangler.jsonc            # Конфигурация воркера, KV и Cron
├── .dev.vars.example         # Шаблон переменных окружения
├── package.json
└── tsconfig.json
```

---

## 🚀 Пошаговая настройка и развертывание

### 1. Установка зависимостей

```bash
bun install
```

### 2. Создание Cloudflare KV Namespace

Создайте KV-хранилище в Cloudflare через Wrangler:

```bash
bun x wrangler kv namespace create MONITOR_KV
```

Команда вернет результат вида:
```jsonc
{ "binding": "MONITOR_KV", "id": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" }
```
Вставьте полученный `id` в файл [`wrangler.jsonc`](file:///Users/b0r9f3d9/Desktop/om/wrangler.jsonc) в поле `kv_namespaces[0].id`.

### 3. Настройка секретов в Cloudflare

Задайте необходимые ключи в Cloudflare через Wrangler CLI:

```bash
# Ключ OpenSea API (с https://opensea.io/developers)
bun x wrangler secret put OPENSEA_API_KEY

# Учетные данные бота Discord (из Discord Developer Portal)
bun x wrangler secret put DISCORD_APPLICATION_ID
bun x wrangler secret put DISCORD_PUBLIC_KEY
bun x wrangler secret put DISCORD_BOT_TOKEN

# ID ветки (треда) в Discord, куда слать алерты
bun x wrangler secret put DISCORD_THREAD_ID
```

*(Опционально)* Для смены отслеживаемой коллекции измените переменную `COLLECTION_SLUG` в [`wrangler.jsonc`](file:///Users/b0r9f3d9/Desktop/om/wrangler.jsonc).

---

### 4. Регистрация Slash-команды `/status` в Discord

Скопируйте `.dev.vars.example` в `.dev.vars` и укажите ваши учетные данные:
```bash
cp .dev.vars.example .dev.vars
```

Запустите скрипт регистрации команды:
```bash
# Мгновенная регистрация для вашего сервера (рекомендуется для тестов, укажите DISCORD_GUILD_ID в .dev.vars):
bun run register-commands

# Либо напрямую передав параметры в строке:
DISCORD_APPLICATION_ID=xxx DISCORD_BOT_TOKEN=yyy DISCORD_GUILD_ID=zzz bun run register-commands
```
> [!TIP]
> При указании `DISCORD_GUILD_ID` команда появляется в Discord мгновенно. Если `DISCORD_GUILD_ID` не указан, команда регистрируется глобально, что может занять до 1 часа из-за кэширования Discord.

---

### 5. Локальный запуск и тестирование

Запустите локальный эмулятор Cloudflare Workers:
```bash
bun run dev
```

В отдельном терминале можно протестировать:
* **Проверка эндпоинта здоровья:**
  ```bash
  curl http://localhost:8787/health
  ```
* **Ручной вызов Cron-триггера:**
  ```bash
  curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
  ```
* **Запуск unit-тестов:**
  ```bash
  bun test
  ```

---

### 6. Деплой в продакшен

Опубликуйте воркер в Cloudflare:
```bash
bun run deploy
```

После деплоя в консоли отобразится URL вашего воркера, например:
`https://opensea-monitor-bot.<username>.workers.dev`

---

### 7. Привязка к Discord Developer Portal

1. Перейдите в [Discord Developer Portal](https://discord.com/developers/applications) -> Ваше приложение.
2. Во вкладке **General Information** найдите поле **Interactions Endpoint URL**.
3. Укажите URL воркера с эндпоинтом `/interactions`:
   ```
   https://opensea-monitor-bot.<username>.workers.dev/interactions
   ```
4. Нажмите **Save Changes**. Discord отправит проверочный запрос (Ping), Worker ответит валидным Pong, и статус станет зеленым.

---

### 8. Права бота в Discord сервере

Убедитесь, что бот добавлен на ваш сервер и имеет следующие права в канале/треде:
* `View Channel`
* `Send Messages`
* `Send Messages in Threads`
* `Embed Links`

---

## 🔍 Использование команды `/status`

В любом канале сервера введите команду:
```
/status
```
Бот мгновенно прочитает актуальный снимок из Cloudflare KV и вернет аккуратный Embed без лишнего визуального шума:
* **Статус воркера** (активен / есть ошибки API)
* **Время последнего опроса OpenSea** с обратным отсчетом (`<t:unix:R>`)
* **Метрики коллекции:**
  * **Сминчено (Total Supply)**: `957 / 1,024 (93.5%)`
  * **Осталось сминтить**: `67 шт.`
  * **Владельцы**: `516`
  * **Floor Price**: `6,600 USDG`
  * **Сеть и Контракт**: `robinhood` | `0x116e...d361`
* **Следующая запланированная стадия** (если есть)
* **Все стадии минта** (актуальные даты старта и конца, цены и лимиты на кошелек)

