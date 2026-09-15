import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Загружает переменные из .dev.vars, если они не переданы напрямую в process.env
 */
function loadDevVars() {
  const envPath = resolve(process.cwd(), '.dev.vars');
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}

loadDevVars();

const APP_ID = process.env.DISCORD_APPLICATION_ID;
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID;

if (!APP_ID || !BOT_TOKEN) {
  console.error('❌ Ошибка: Не заданы DISCORD_APPLICATION_ID или DISCORD_BOT_TOKEN.');
  console.error('Укажите их в .dev.vars или передайте как переменные окружения:');
  console.error('DISCORD_APPLICATION_ID=xxx DISCORD_BOT_TOKEN=yyy bun run scripts/register-commands.ts\n');
  process.exit(1);
}

const commands = [
  {
    name: 'status',
    description: 'Проверить статус работы бота и состояние коллекции OpenSea',
    type: 1 // CHAT_INPUT
  }
];

async function register() {
  const isGuild = Boolean(GUILD_ID && GUILD_ID.trim().length > 0);

  const endpoint = isGuild
    ? `https://discord.com/api/v10/applications/${APP_ID}/guilds/${GUILD_ID}/commands`
    : `https://discord.com/api/v10/applications/${APP_ID}/commands`;

  console.log(`📡 Регистрация Slash-команд в Discord...`);
  console.log(`Режим: ${isGuild ? `Мгновенный для сервера (Guild ID: ${GUILD_ID})` : 'Глобальный (может обновляться до 1 часа)'}`);

  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      'Authorization': `Bot ${BOT_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });

  if (res.ok) {
    const data = await res.json();
    console.log('✅ Команды успешно зарегистрированы в Discord!');
    console.log(data);
  } else {
    const err = await res.text();
    console.error(`❌ Ошибка регистрации команд (${res.status}):`, err);
    process.exit(1);
  }
}

register();
