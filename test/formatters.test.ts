import { describe, expect, test } from 'bun:test';
import { formatWeiPrice, normalizeStage } from '../src/opensea';
import {
  formatDiscordTime,
  formatStatusEmbed,
  formatAlertEmbed,
  formatErrorAlertEmbed,
  formatRecoveryAlertEmbed
} from '../src/formatters';

describe('Formatters & Helpers', () => {
  test('formatWeiPrice корректно переводит wei в ETH', () => {
    expect(formatWeiPrice('0')).toBe('Free');
    expect(formatWeiPrice(null)).toBe('Free');
    expect(formatWeiPrice(undefined)).toBe('Free');
    expect(formatWeiPrice('1000000000000000000')).toBe('1 ETH');
    expect(formatWeiPrice('50000000000000000')).toBe('0.05 ETH');
    expect(formatWeiPrice('250000000000000000')).toBe('0.25 ETH');
    expect(formatWeiPrice('1000000000000000')).toBe('0.001 ETH');
  });

  test('formatDiscordTime формирует валидные нативные теги Discord', () => {
    const iso = '2026-10-01T12:00:00.000Z';
    const unix = Math.floor(new Date(iso).getTime() / 1000);
    const result = formatDiscordTime(iso);

    expect(result).toBe(`<t:${unix}:F> (<t:${unix}:R>)`);
    expect(formatDiscordTime(null)).toBe('N/A');
  });

  test('normalizeStage правильно обрабатывает поля', () => {
    const stage = normalizeStage({
      uuid: 'abc-123',
      label: 'VIP Mint',
      price: '50000000000000000',
      start_time: '2026-10-01T12:00:00Z',
      max_per_wallet: 3
    });

    expect(stage.name).toBe('VIP Mint');
    expect(stage.price_formatted).toBe('0.05 ETH');
    expect(stage.max_per_wallet).toBe(3);
  });

  test('formatStatusEmbed генерирует корректный Embed объект', () => {
    const embed = formatStatusEmbed(null, '2026-09-16T00:00:00Z', null, 'test-slug');
    expect(embed.title).toContain('test-slug');
    expect(embed.fields.length).toBeGreaterThanOrEqual(2);
  });

  test('formatStatusEmbed корректно выводит остаток сапплая и не содержит удаленных секций', () => {
    const mockSnap: any = {
      slug: 'rare-friends-genesis',
      name: 'Rare Friends Genesis',
      opensea_url: 'https://opensea.io/collection/rare-friends-genesis',
      total_supply: 957,
      max_supply: 1024,
      remaining_supply: 67,
      num_owners: 517,
      floor_price: 6444,
      floor_price_symbol: 'USDG',
      chain: 'robinhood',
      contract_address: '0x116eaa62241751e0c98da43d458600c6c17cd361',
      has_active_drop: true,
      is_minting: true,
      active_stage: {
        uuid: '1',
        name: 'Whitelist FCFS',
        stage_type: 'signed_presale',
        start_time: '2026-09-14T20:00:20Z',
        end_time: '2026-09-16T14:00:20Z',
        price_raw: '0',
        price_formatted: 'Free',
        max_per_wallet: '1'
      },
      next_stage: null,
      stages: []
    };

    const embed = formatStatusEmbed(mockSnap, '2026-09-16T00:00:00Z', null, 'rare-friends-genesis');
    const fieldNames = embed.fields.map(f => f.name);

    // Проверяем, что удаленные секции отсутствуют
    expect(fieldNames).not.toContain('🔥 Текущая активная стадия');
    expect(fieldNames).not.toContain('🚀 Минт прямо сейчас?');

    // Проверяем, что метрики содержат сминчено и остаток
    const metricsField = embed.fields.find(f => f.name.includes('Метрики коллекции'));
    expect(metricsField?.value).toContain('957 / 1,024');
    expect(metricsField?.value).toContain('Осталось сминтить');
    expect(metricsField?.value).toContain('67');
    expect(metricsField?.value).toContain('6,444 USDG');
  });

  test('formatErrorAlertEmbed генерирует корректный аварийный Embed с причиной сбоя', () => {
    const embed = formatErrorAlertEmbed('rare-friends-genesis', '429 Rate Limit Exceeded', '2026-09-16T01:00:00Z');
    expect(embed.title).toContain('Сбой опроса OpenSea API');
    expect(embed.color).toBe(0xed4245);
    expect(embed.fields[0]?.value).toContain('429 Rate Limit Exceeded');
  });

  test('formatRecoveryAlertEmbed генерирует корректный Embed восстановления связи', () => {
    const embed = formatRecoveryAlertEmbed('Rare Friends Genesis', 'https://opensea.io/collection/rare-friends-genesis', '2026-09-16T01:05:00Z');
    expect(embed.title).toContain('Связь с OpenSea API восстановлена');
    expect(embed.color).toBe(0x57f287);
    expect(embed.description).toContain('Rare Friends Genesis');
  });
});

