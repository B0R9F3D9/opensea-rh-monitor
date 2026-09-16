import { Hono } from 'hono';
import { InteractionResponseType, InteractionType } from 'discord-interactions';
import { Env, CollectionSnapshot } from './types';
import { fetchCollectionSnapshot } from './opensea';
import { compareSnapshots, hasCriticalDiffs } from './comparator';
import { formatAlertEmbed, formatErrorAlertEmbed, formatRecoveryAlertEmbed, formatStatusEmbed } from './formatters';
import { sendThreadMessage, verifyDiscordSignature } from './discord';

const DEFAULT_COLLECTION_SLUG = 'rare-friends-genesis';

// -------------------------------------------------------------
// 1. HONO APP: ОБРАБОТКА HTTP И DISCORD INTERACTION
// -------------------------------------------------------------
export const app = new Hono<{ Bindings: Env }>();

app.get('/', (c) => {
  return c.text('OpenSea Discord Monitor Bot is running on Cloudflare Workers!');
});

app.get('/health', async (c) => {
  const lastCheckedAt = await c.env.MONITOR_KV.get('last_checked_at');
  const lastError = await c.env.MONITOR_KV.get('last_error');
  const slug = c.env.COLLECTION_SLUG || DEFAULT_COLLECTION_SLUG;

  return c.json({
    status: 'ok',
    monitored_collection: slug,
    last_checked_at: lastCheckedAt,
    last_error: lastError,
    timestamp: new Date().toISOString()
  });
});

app.post('/interactions', async (c) => {
  const signature = c.req.header('x-signature-ed25519');
  const timestamp = c.req.header('x-signature-timestamp');
  const rawBody = await c.req.text();

  // 1. Валидация подписи Ed25519 от Discord
  const isValid = await verifyDiscordSignature(
    rawBody,
    signature ?? null,
    timestamp ?? null,
    c.env.DISCORD_PUBLIC_KEY
  );

  if (!isValid) {
    return c.text('Invalid request signature', 401);
  }

  let interaction: any;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return c.text('Malformed JSON payload', 400);
  }

  // 2. Обработка Ping от Discord (при верификации URL в Developer Portal)
  if (interaction.type === InteractionType.PING) {
    return c.json({ type: InteractionResponseType.PONG });
  }

  // 3. Обработка Slash-команд
  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    const commandName = interaction.data?.name;

    if (commandName === 'status') {
      const slug = c.env.COLLECTION_SLUG || DEFAULT_COLLECTION_SLUG;
      const lastCheckedAt = await c.env.MONITOR_KV.get('last_checked_at');
      const lastError = await c.env.MONITOR_KV.get('last_error');
      const rawSnapshot = await c.env.MONITOR_KV.get('last_snapshot');

      let snapshot: CollectionSnapshot | null = null;
      if (rawSnapshot) {
        try {
          snapshot = JSON.parse(rawSnapshot);
        } catch (err) {
          console.error('Ошибка парсинга снапшота из KV:', err);
        }
      }

      const embed = formatStatusEmbed(snapshot, lastCheckedAt, lastError, slug);

      return c.json({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          embeds: [embed]
        }
      });
    }
  }

  return c.text('Unknown interaction', 400);
});

// -------------------------------------------------------------
// 2. CRON PIPELINE: ВЫПОЛНЯЕТСЯ КАЖДУЮ МИНУТУ
// -------------------------------------------------------------
export async function handleScheduled(env: Env): Promise<void> {
  const now = new Date().toISOString();
  const slug = env.COLLECTION_SLUG || DEFAULT_COLLECTION_SLUG;

  // Фиксируем факт запуска крона
  await env.MONITOR_KV.put('last_checked_at', now);

  try {
    const newSnapshot = await fetchCollectionSnapshot(slug, env.OPENSEA_API_KEY, env.MAX_SUPPLY);

    // Если ранее был отправлен алерт об аварии/сбое - отправляем уведомление о восстановлении
    const hadErrorAlert = await env.MONITOR_KV.get('error_alert_active');
    if (hadErrorAlert) {
      console.log(`[Cron] Связь с OpenSea восстановлена! Отправляем уведомление в Discord тред...`);
      const recoveryEmbed = formatRecoveryAlertEmbed(
        newSnapshot.name,
        newSnapshot.opensea_url,
        now
      );
      await sendThreadMessage(env.DISCORD_THREAD_ID, env.DISCORD_BOT_TOKEN, {
        content: `✅ **Связь с OpenSea API восстановлена для коллекции [${newSnapshot.name}](<${newSnapshot.opensea_url}>)!**`,
        embeds: [recoveryEmbed]
      });
      await env.MONITOR_KV.delete('error_alert_active');
    }

    // Снимаем статус ошибки, если запрос прошел успешно
    await env.MONITOR_KV.delete('last_error');

    const rawOldSnapshot = await env.MONITOR_KV.get('last_snapshot');

    if (!rawOldSnapshot) {
      // Первый запуск: сохраняем начальный базовый снапшот
      console.log(`[Cron] Первичный запуск: сохраняем снапшот для ${slug}`);
      await env.MONITOR_KV.put('last_snapshot', JSON.stringify(newSnapshot));
      return;
    }

    const oldSnapshot = JSON.parse(rawOldSnapshot) as CollectionSnapshot;
    const diffs = compareSnapshots(oldSnapshot, newSnapshot);

    if (diffs.length > 0) {
      console.log(`[Cron] Обнаружены изменения (${diffs.length}):`, diffs);

      // Проверяем, есть ли критические изменения (исключая спам по сапплаю)
      if (hasCriticalDiffs(diffs)) {
        const criticalDiffs = diffs.filter((d) => d.critical);
        const alertEmbed = formatAlertEmbed(
          newSnapshot.name,
          newSnapshot.opensea_url,
          newSnapshot.image_url,
          criticalDiffs
        );

        console.log(`[Cron] Отправляем алерт в Discord тред ${env.DISCORD_THREAD_ID}...`);
        await sendThreadMessage(env.DISCORD_THREAD_ID, env.DISCORD_BOT_TOKEN, {
          content: `🚨 **Изменения в коллекции [${newSnapshot.name}](<${newSnapshot.opensea_url}>)!**`,
          embeds: [alertEmbed]
        });
      }

      // Всегда обновляем снапшот в KV, чтобы сохранить актуальный supply и стадии
      await env.MONITOR_KV.put('last_snapshot', JSON.stringify(newSnapshot));
    }
  } catch (err: any) {
    const errorMessage = err?.message || String(err);
    console.error(`[Cron Pipeline Error]:`, err);
    await env.MONITOR_KV.put('last_error', `${now}: ${errorMessage}`);

    // Проверяем, отправляли ли мы уже алерт об этой аварии (защита от спама каждую минуту при даунтайме)
    const hadErrorAlert = await env.MONITOR_KV.get('error_alert_active');
    if (!hadErrorAlert) {
      console.log(`[Cron] Отправляем алерт об ошибке опроса OpenSea в Discord тред ${env.DISCORD_THREAD_ID}...`);
      const errorEmbed = formatErrorAlertEmbed(slug, errorMessage, now);
      await sendThreadMessage(env.DISCORD_THREAD_ID, env.DISCORD_BOT_TOKEN, {
        content: `⚠️ **Внимание: Сбой при получении данных с OpenSea API!**`,
        embeds: [errorEmbed]
      });
      // Фиксируем, что алерт отправлен
      await env.MONITOR_KV.put('error_alert_active', now);
    }
  }
}

// -------------------------------------------------------------
// 3. EXPORT FOR CLOUDFLARE WORKERS
// -------------------------------------------------------------
export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(handleScheduled(env));
  }
};
