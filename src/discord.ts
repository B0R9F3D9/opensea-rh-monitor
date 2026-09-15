import { verifyKey } from 'discord-interactions';

/**
 * Валидирует Ed25519-подпись входящего запроса от Discord.
 */
export async function verifyDiscordSignature(
  rawBody: string,
  signature: string | null,
  timestamp: string | null,
  publicKey: string
): Promise<boolean> {
  if (!signature || !timestamp || !publicKey) {
    return false;
  }

  try {
    return await verifyKey(rawBody, signature, timestamp, publicKey);
  } catch (err) {
    console.error('[Discord Security] Ошибка проверки подписи:', err);
    return false;
  }
}

/**
 * Снимает архивацию с треда Discord, если он был автоматически архивирован.
 */
async function unarchiveThread(threadId: string, botToken: string): Promise<boolean> {
  try {
    const res = await fetch(`https://discord.com/api/v10/channels/${threadId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bot ${botToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ archived: false })
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`[Discord API] Не удалось разархивировать тред ${threadId}: ${res.status} ${errText}`);
      return false;
    }

    console.log(`[Discord API] Тред ${threadId} успешно разархивирован.`);
    return true;
  } catch (err) {
    console.error(`[Discord API] Ошибка при разархивации треда:`, err);
    return false;
  }
}

/**
 * Отправляет сообщение в тред Discord с поддержкой авторазархивации при ошибке 50083.
 */
export async function sendThreadMessage(
  threadId: string,
  botToken: string,
  payload: { content?: string; embeds?: any[] }
): Promise<boolean> {
  const url = `https://discord.com/api/v10/channels/${threadId}/messages`;
  const headers = {
    'Authorization': `Bot ${botToken}`,
    'Content-Type': 'application/json'
  };

  try {
    let res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    // Краевой случай 5: Тред архивирован (код ошибки Discord 50083)
    if (!res.ok && res.status === 400) {
      const errorJson = (await res.clone().json().catch(() => null)) as { code?: number } | null;
      if (errorJson?.code === 50083) {
        console.warn(`[Discord API] Тред ${threadId} архивирован. Выполняем автоматическую разархивацию...`);
        const unarchived = await unarchiveThread(threadId, botToken);
        if (unarchived) {
          // Повторяем отправку сообщения
          res = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload)
          });
        }
      }
    }

    if (!res.ok) {
      const errorText = await res.text();
      console.error(`[Discord API] Ошибка отправки сообщения в тред: ${res.status} ${errorText}`);
      return false;
    }

    return true;
  } catch (err) {
    console.error(`[Discord API] Сетевая ошибка отправки в тред:`, err);
    return false;
  }
}
