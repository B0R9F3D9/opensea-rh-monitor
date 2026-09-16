import { describe, expect, test } from 'bun:test';
import { compareSnapshots, hasCriticalDiffs } from '../src/comparator';
import { CollectionSnapshot, DropStage } from '../src/types';

function createMockSnapshot(overrides: Partial<CollectionSnapshot> = {}): CollectionSnapshot {
  const defaultStage1: DropStage = {
    uuid: 'stage_whitelist',
    name: 'Allowlist',
    stage_type: 'allowlist',
    start_time: '2026-10-01T12:00:00Z',
    end_time: '2026-10-01T16:00:00Z',
    price_raw: '50000000000000000',
    price_formatted: '0.05 ETH',
    max_per_wallet: 2
  };

  const defaultStage2: DropStage = {
    uuid: 'stage_public',
    name: 'Public',
    stage_type: 'public_sale',
    start_time: '2026-10-01T16:00:00Z',
    end_time: '2026-10-02T16:00:00Z',
    price_raw: '80000000000000000',
    price_formatted: '0.08 ETH',
    max_per_wallet: 5
  };

  return {
    slug: 'rare-friends-genesis',
    name: 'Rare Friends Genesis',
    description: 'Test NFT collection',
    image_url: 'https://example.com/image.png',
    opensea_url: 'https://opensea.io/collection/rare-friends-genesis',
    chain: 'ethereum',
    contract_address: '0x1234567890abcdef1234567890abcdef12345678',
    total_supply: 50,
    max_supply: 1000,
    remaining_supply: 950,
    num_owners: 30,
    floor_price: 0.1,
    floor_price_symbol: 'ETH',
    has_active_drop: true,
    is_minting: false,
    active_stage: null,
    next_stage: defaultStage1,
    stages: [defaultStage1, defaultStage2],
    last_updated: '2026-09-16T00:00:00Z',
    ...overrides
  };
}

describe('Comparator & Diff Engine', () => {
  test('Возвращает пустой diff при отсутствии изменений', () => {
    const snapA = createMockSnapshot();
    const snapB = createMockSnapshot();

    const diffs = compareSnapshots(snapA, snapB);
    expect(diffs.length).toBe(0);
    expect(hasCriticalDiffs(diffs)).toBe(false);
  });

  test('Детектирует старт минта (is_minting: false -> true) как критический алерт', () => {
    const snapA = createMockSnapshot({ is_minting: false });
    const snapB = createMockSnapshot({ is_minting: true });

    const diffs = compareSnapshots(snapA, snapB);
    expect(diffs.length).toBe(1);
    expect(diffs[0].field).toBe('Статус минта (is_minting)');
    expect(diffs[0].critical).toBe(true);
    expect(hasCriticalDiffs(diffs)).toBe(true);
  });

  test('Не создает ложных диффов при изменении порядка элементов в массиве stages', () => {
    const snapA = createMockSnapshot();
    // Меняем порядок стадий местами
    const snapB = createMockSnapshot({
      stages: [snapA.stages[1]!, snapA.stages[0]!]
    });

    const diffs = compareSnapshots(snapA, snapB);
    expect(diffs.length).toBe(0);
    expect(hasCriticalDiffs(diffs)).toBe(false);
  });

  test('Детектирует сдвиг даты начала стадии минта', () => {
    const snapA = createMockSnapshot();
    const snapB = createMockSnapshot({
      stages: [
        { ...snapA.stages[0]!, start_time: '2026-10-01T14:00:00Z' },
        snapA.stages[1]!
      ]
    });

    const diffs = compareSnapshots(snapA, snapB);
    expect(diffs.length).toBe(1);
    expect(diffs[0].field).toContain('Время старта');
    expect(diffs[0].critical).toBe(true);
    expect(hasCriticalDiffs(diffs)).toBe(true);
  });

  test('Детектирует изменение цены этапа', () => {
    const snapA = createMockSnapshot();
    const snapB = createMockSnapshot({
      stages: [
        snapA.stages[0]!,
        { ...snapA.stages[1]!, price_raw: '0', price_formatted: 'Free' }
      ]
    });

    const diffs = compareSnapshots(snapA, snapB);
    expect(diffs.length).toBe(1);
    expect(diffs[0].field).toContain('Цена');
    expect(diffs[0].newValue).toBe('Free');
    expect(diffs[0].critical).toBe(true);
  });

  test('ИЗБЕЖАНИЕ СПАМА: Изменение total_supply во время минта НЕ является критическим алертом', () => {
    const snapA = createMockSnapshot({ total_supply: 100, max_supply: 1000 });
    const snapB = createMockSnapshot({ total_supply: 105, max_supply: 1000 });

    const diffs = compareSnapshots(snapA, snapB);
    // Diff должен быть зафиксирован для сохранения в KV
    expect(diffs.length).toBe(1);
    expect(diffs[0].field).toBe('Total Supply');
    // Но critical должен быть false, чтобы не спамить в Discord тред каждую минуту!
    expect(diffs[0].critical).toBe(false);
    expect(hasCriticalDiffs(diffs)).toBe(false);
  });

  test('Sold Out: Достижение max_supply превращается в критический алерт', () => {
    const snapA = createMockSnapshot({ total_supply: 995, max_supply: 1000 });
    const snapB = createMockSnapshot({ total_supply: 1000, max_supply: 1000 });

    const diffs = compareSnapshots(snapA, snapB);
    expect(diffs.length).toBe(1);
    expect(diffs[0].field).toBe('Total Supply');
    expect(diffs[0].critical).toBe(true);
    expect(hasCriticalDiffs(diffs)).toBe(true);
  });
});
