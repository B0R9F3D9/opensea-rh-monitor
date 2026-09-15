import { CollectionSnapshot, DiffItem, DropStage } from './types';

/**
 * Сравнивает две стадии минта и возвращает список различий.
 */
function compareStages(oldStage: DropStage, newStage: DropStage): DiffItem[] {
  const diffs: DiffItem[] = [];

  if (oldStage.start_time !== newStage.start_time) {
    diffs.push({
      field: `Стадия "${newStage.name}": Время старта`,
      oldValue: oldStage.start_time || 'N/A',
      newValue: newStage.start_time || 'N/A',
      description: `Изменилось время начала этапа "${newStage.name}"`,
      critical: true
    });
  }

  if (oldStage.end_time !== newStage.end_time) {
    diffs.push({
      field: `Стадия "${newStage.name}": Время окончания`,
      oldValue: oldStage.end_time || 'N/A',
      newValue: newStage.end_time || 'N/A',
      description: `Изменилось время окончания этапа "${newStage.name}"`,
      critical: true
    });
  }

  if (oldStage.price_raw !== newStage.price_raw) {
    diffs.push({
      field: `Стадия "${newStage.name}": Цена`,
      oldValue: oldStage.price_formatted,
      newValue: newStage.price_formatted,
      description: `Изменилась цена минта для этапа "${newStage.name}"`,
      critical: true
    });
  }

  if (oldStage.max_per_wallet !== newStage.max_per_wallet) {
    diffs.push({
      field: `Стадия "${newStage.name}": Лимит на кошелек`,
      oldValue: String(oldStage.max_per_wallet ?? 'Без лимита'),
      newValue: String(newStage.max_per_wallet ?? 'Без лимита'),
      description: `Изменился лимит на кошелек для этапа "${newStage.name}"`,
      critical: true
    });
  }

  return diffs;
}

/**
 * Вычисляет различия между старым и новым снимком коллекции.
 * Разделяет изменения на критические (сдвиги дат, смена статуса минта, цен)
 * и информационные (например, увеличение total_supply во время минта).
 */
export function compareSnapshots(
  oldSnap: CollectionSnapshot,
  newSnap: CollectionSnapshot
): DiffItem[] {
  const diffs: DiffItem[] = [];

  // 1. Статус минта (is_minting) - КРИТИЧЕСКИЙ АЛЕРТ
  if (oldSnap.is_minting !== newSnap.is_minting) {
    diffs.push({
      field: 'Статус минта (is_minting)',
      oldValue: oldSnap.is_minting ? '🟢 Активен' : '🔴 Завершен / Не начат',
      newValue: newSnap.is_minting ? '🟢 Активен' : '🔴 Завершен / Не начат',
      description: newSnap.is_minting
        ? '🚀 **Минт официально начался!**'
        : '⏹️ **Минт завершился или приостановлен!**',
      critical: true
    });
  }

  // 2. Смена активной стадии
  const oldActiveName = oldSnap.active_stage?.name || 'Отсутствует';
  const newActiveName = newSnap.active_stage?.name || 'Отсутствует';
  if (oldActiveName !== newActiveName) {
    diffs.push({
      field: 'Активная стадия',
      oldValue: oldActiveName,
      newValue: newActiveName,
      description: `Текущая активная фаза минта переключилась на "${newActiveName}"`,
      critical: true
    });
  }

  // 3. Смена следующей стадии
  const oldNextName = oldSnap.next_stage?.name || 'Отсутствует';
  const newNextName = newSnap.next_stage?.name || 'Отсутствует';
  if (oldNextName !== newNextName) {
    diffs.push({
      field: 'Следующая стадия',
      oldValue: oldNextName,
      newValue: newNextName,
      description: `Следующая запланированная фаза: "${newNextName}"`,
      critical: true
    });
  }

  // 4. Анализ этапов минта по Map (защита от изменения порядка стадий в массиве)
  const oldStagesMap = new Map<string, DropStage>();
  for (const s of oldSnap.stages) {
    oldStagesMap.set(s.name, s);
  }

  const newStagesMap = new Map<string, DropStage>();
  for (const s of newSnap.stages) {
    newStagesMap.set(s.name, s);
  }

  // Проверка новых или изменившихся стадий
  for (const [name, newStage] of newStagesMap.entries()) {
    const oldStage = oldStagesMap.get(name);
    if (!oldStage) {
      diffs.push({
        field: `Новая стадия: ${name}`,
        oldValue: 'Не существовала',
        newValue: `${newStage.price_formatted} | Старт: ${newStage.start_time || 'N/A'}`,
        description: `Добавлена новая стадия минта: "${name}"`,
        critical: true
      });
    } else {
      diffs.push(...compareStages(oldStage, newStage));
    }
  }

  // Проверка удаленных стадий
  for (const [name] of oldStagesMap.entries()) {
    if (!newStagesMap.has(name)) {
      diffs.push({
        field: `Удалена стадия: ${name}`,
        oldValue: name,
        newValue: 'Удалена',
        description: `Стадия "${name}" была удалена из расписания`,
        critical: true
      });
    }
  }

  // 5. Название коллекции
  if (oldSnap.name !== newSnap.name) {
    diffs.push({
      field: 'Название коллекции',
      oldValue: oldSnap.name,
      newValue: newSnap.name,
      description: `Название коллекции изменено на "${newSnap.name}"`,
      critical: true
    });
  }

  // 6. Total Supply (Информационное поле - НЕ триггерит критический алерт во избежание спама)
  if (oldSnap.total_supply !== newSnap.total_supply && newSnap.total_supply !== null) {
    const isSoldOut =
      newSnap.max_supply !== null && newSnap.total_supply >= newSnap.max_supply;

    diffs.push({
      field: 'Total Supply',
      oldValue: String(oldSnap.total_supply ?? 'N/A'),
      newValue: String(newSnap.total_supply),
      description: isSoldOut
        ? `🎉 **Коллекция распродана (Sold Out)!** Всего: ${newSnap.total_supply}`
        : `Изменилось количество выпущенных NFT: ${oldSnap.total_supply} -> ${newSnap.total_supply}`,
      // Если Sold Out - это критический алерт, иначе информационный (сохраняется в KV, но без спама в чат)
      critical: isSoldOut
    });
  }

  return diffs;
}

/**
 * Проверяет, есть ли среди изменений хотя бы одно критическое,
 * требующее немедленной отправки алерта в Discord тред.
 */
export function hasCriticalDiffs(diffs: DiffItem[]): boolean {
  return diffs.some((d) => d.critical);
}
