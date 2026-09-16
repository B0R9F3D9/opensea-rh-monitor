import { CollectionSnapshot, DiffItem, DropStage } from './types';

/**
 * Преобразует ISO-строку даты в нативные интерактивные теги времени Discord.
 * Формат: <t:UNIX:F> (<t:UNIX:R>)
 */
export function formatDiscordTime(isoString?: string | null): string {
  if (!isoString) return 'N/A';

  try {
    const time = new Date(isoString).getTime();
    if (isNaN(time)) return isoString;

    const unix = Math.floor(time / 1000);
    return `<t:${unix}:F> (<t:${unix}:R>)`;
  } catch {
    return isoString;
  }
}

/**
 * Преобразует ISO-строку даты в краткий относительный тег Discord <t:UNIX:R>.
 */
export function formatDiscordRelativeTime(isoString?: string | null): string {
  if (!isoString) return 'Никогда';

  try {
    const time = new Date(isoString).getTime();
    if (isNaN(time)) return isoString;

    const unix = Math.floor(time / 1000);
    return `<t:${unix}:F> (<t:${unix}:R>)`;
  } catch {
    return isoString;
  }
}

/**
 * Форматирует строку описания одной стадии минта.
 */
function formatStageSummary(stage: DropStage): string {
  const parts: string[] = [
    `• **${stage.name}** (${stage.stage_type})`,
    `  💰 Цена: \`${stage.price_formatted}\``
  ];

  if (stage.start_time) {
    parts.push(`  ⏳ Старт: ${formatDiscordTime(stage.start_time)}`);
  }
  if (stage.end_time) {
    parts.push(`  🛑 Конец: ${formatDiscordTime(stage.end_time)}`);
  }
  if (stage.max_per_wallet) {
    parts.push(`  🎒 Лимит: \`${stage.max_per_wallet}\` на кошелек`);
  }

  return parts.join('\n');
}

/**
 * Генерирует Rich Embed для Slash-команды /status.
 */
export function formatStatusEmbed(
  snapshot: CollectionSnapshot | null,
  lastCheckedAt: string | null,
  lastError: string | null,
  collectionSlug: string
) {
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    {
      name: '🤖 Статус воркера',
      value: lastError ? '⚠️ Работает (с ошибками API)' : '🟢 Работает стабильно',
      inline: true
    },
    {
      name: '⏱️ Последний опрос OpenSea',
      value: formatDiscordRelativeTime(lastCheckedAt),
      inline: true
    }
  ];

  if (!snapshot) {
    fields.push({
      name: '📦 Снимок коллекции',
      value: `Данные для коллекции \`${collectionSlug}\` еще не успели загрузиться. Крон выполнится в течение 1 минуты.`,
      inline: false
    });

    return {
      title: `Статус мониторинга: ${collectionSlug}`,
      color: 0x5865f2, // Blurple
      fields,
      footer: { text: 'OpenSea Cloudflare Monitor' },
      timestamp: new Date().toISOString()
    };
  }

  // Общие данные о коллекции
  const metricsLines: string[] = [];

  if (snapshot.total_supply !== null) {
    if (snapshot.max_supply !== null) {
      const pct = ((snapshot.total_supply / snapshot.max_supply) * 100).toFixed(1);
      metricsLines.push(
        `• **Сминчено (Total Supply)**: \`${snapshot.total_supply.toLocaleString()} / ${snapshot.max_supply.toLocaleString()}\` (${pct}%)`
      );
    } else {
      metricsLines.push(`• **Сминчено (Total Supply)**: \`${snapshot.total_supply.toLocaleString()}\``);
    }
  } else {
    metricsLines.push(`• **Total Supply**: \`N/A\``);
  }

  if (snapshot.remaining_supply !== null) {
    metricsLines.push(`• **Осталось сминтить**: \`${snapshot.remaining_supply.toLocaleString()}\` шт.`);
  }

  metricsLines.push(`• **Владельцы**: \`${snapshot.num_owners?.toLocaleString() ?? 'N/A'}\``);

  const priceFormatted =
    snapshot.floor_price !== null
      ? `${snapshot.floor_price.toLocaleString()} ${snapshot.floor_price_symbol || 'ETH'}`
      : 'N/A';
  metricsLines.push(`• **Floor Price**: \`${priceFormatted}\``);

  const contractDisplay = snapshot.contract_address
    ? `${snapshot.contract_address.slice(0, 6)}...${snapshot.contract_address.slice(-4)}`
    : 'N/A';
  metricsLines.push(`• **Сеть / Контракт**: \`${snapshot.chain || 'ethereum'}\` | \`${contractDisplay}\``);

  fields.push({
    name: '📊 Метрики коллекции',
    value: metricsLines.join('\n'),
    inline: false
  });

  // Стадии минта (SeaDrop)
  if (!snapshot.has_active_drop) {
    fields.push({
      name: '🌊 Drop (SeaDrop)',
      value: 'У этой коллекции нет активного SeaDrop расписания на OpenSea.',
      inline: false
    });
  } else {
    if (snapshot.next_stage) {
      fields.push({
        name: '⏰ Следующая запланированная стадия',
        value: formatStageSummary(snapshot.next_stage),
        inline: false
      });
    }

    if (snapshot.stages.length > 0) {
      const allStagesText = snapshot.stages.map(formatStageSummary).join('\n\n');
      // Ограничение длины поля Discord (макс 1024 символа)
      fields.push({
        name: `📅 Все стадии минта (${snapshot.stages.length})`,
        value: allStagesText.length > 1000 ? `${allStagesText.slice(0, 990)}...` : allStagesText,
        inline: false
      });
    }
  }

  if (lastError) {
    fields.push({
      name: '⚠️ Последнее предупреждение API',
      value: `\`${lastError.slice(0, 500)}\``,
      inline: false
    });
  }

  return {
    title: `Коллекция: ${snapshot.name}`,
    url: snapshot.opensea_url,
    color: snapshot.is_minting ? 0x57f287 : 0x5865f2, // Green if minting, Blurple if not
    thumbnail: snapshot.image_url ? { url: snapshot.image_url } : undefined,
    fields,
    footer: { text: `OpenSea Monitor • ${snapshot.slug}` },
    timestamp: new Date().toISOString()
  };
}

/**
 * Генерирует Rich Embed для уведомления об изменениях в тред Discord.
 */
export function formatAlertEmbed(
  collectionName: string,
  openseaUrl: string,
  imageUrl: string | null,
  diffs: DiffItem[]
) {
  const fields = diffs.map((d) => ({
    name: `${d.field}`,
    value: `${d.description}\nБыло: \`${d.oldValue}\` ➔ Стало: \`${d.newValue}\``,
    inline: false
  }));

  return {
    title: `🚨 Обнаружены изменения: ${collectionName}`,
    url: openseaUrl,
    description: `В настройках коллекции или стадиях минта на OpenSea зафиксированы изменения:`,
    color: 0xffa500, // Vibrant Orange
    thumbnail: imageUrl ? { url: imageUrl } : undefined,
    fields,
    footer: { text: 'OpenSea Real-time Worker Alert' },
    timestamp: new Date().toISOString()
  };
}

/**
 * Генерирует Rich Embed при сбое опроса OpenSea API по крону.
 */
export function formatErrorAlertEmbed(
  collectionSlug: string,
  errorMessage: string,
  isoTimestamp: string
) {
  return {
    title: `⚠️ Сбой опроса OpenSea API`,
    description: `Не удалось спарсить актуальные данные для коллекции \`${collectionSlug}\`.`,
    color: 0xed4245, // Red
    fields: [
      {
        name: 'Причина ошибки',
        value: `\`\`\`\n${errorMessage.slice(0, 900)}\n\`\`\``,
        inline: false
      },
      {
        name: 'Время сбоя',
        value: formatDiscordTime(isoTimestamp),
        inline: true
      },
      {
        name: 'Статус',
        value: '🔁 Бот продолжит попытки каждую минуту',
        inline: true
      }
    ],
    footer: { text: 'OpenSea Monitoring Worker • Error Alert' },
    timestamp: isoTimestamp
  };
}

/**
 * Генерирует Rich Embed при успешном восстановлении связи с OpenSea API.
 */
export function formatRecoveryAlertEmbed(
  collectionName: string,
  openseaUrl: string,
  isoTimestamp: string
) {
  return {
    title: `✅ Связь с OpenSea API восстановлена`,
    url: openseaUrl,
    description: `Сбор данных и мониторинг коллекции **${collectionName}** возобновлен в штатном режиме.`,
    color: 0x57f287, // Green
    fields: [
      {
        name: 'Время восстановления',
        value: formatDiscordTime(isoTimestamp),
        inline: true
      },
      {
        name: 'Состояние',
        value: '🟢 Все системы работают стабильно',
        inline: true
      }
    ],
    footer: { text: 'OpenSea Monitoring Worker • Recovery Alert' },
    timestamp: isoTimestamp
  };
}

