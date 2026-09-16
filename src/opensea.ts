import {
  CollectionSnapshot,
  DropStage,
  OpenSeaCollectionResponse,
  OpenSeaDropResponse,
  OpenSeaDropStageRaw,
  OpenSeaStatsResponse
} from './types';

/**
 * Преобразует строковое значение wei в форматированную строку ETH (например, 0.05 ETH или Free).
 */
export function formatWeiPrice(weiStr?: string | null): string {
  if (!weiStr || weiStr === '0') return 'Free';

  try {
    const wei = BigInt(weiStr);
    if (wei === 0n) return 'Free';

    const oneEth = 1_000_000_000_000_000_000n;
    const ethWhole = wei / oneEth;
    const remainder = wei % oneEth;

    if (remainder === 0n) {
      return `${ethWhole.toString()} ETH`;
    }

    const remainderStr = remainder
      .toString()
      .padStart(18, '0')
      .slice(0, 4)
      .replace(/0+$/, '');

    return `${ethWhole.toString()}.${remainderStr || '0'} ETH`;
  } catch {
    return `${weiStr} wei`;
  }
}

/**
 * Нормализует сырой объект стадии OpenSea в структуру DropStage.
 */
export function normalizeStage(raw: OpenSeaDropStageRaw, fallbackName = 'Stage'): DropStage {
  const name = raw.label || raw.name || raw.stage_type || fallbackName;
  const stageType = raw.stage_type || 'unknown';
  const priceRaw = raw.price || '0';

  return {
    uuid: raw.uuid || `${name}_${raw.start_time || 'nostart'}`,
    name,
    stage_type: stageType,
    start_time: raw.start_time || null,
    end_time: raw.end_time || null,
    price_raw: priceRaw,
    price_formatted: formatWeiPrice(priceRaw),
    max_per_wallet: raw.max_per_wallet ?? null
  };
}

/**
 * Запрашивает и собирает полный снимок коллекции из трех эндпоинтов OpenSea API v2:
 * 1. /api/v2/drops/{slug} (информация о стадиях минта SeaDrop)
 * 2. /api/v2/collections/{slug} (метаданные коллекции)
 * 3. /api/v2/collections/{slug}/stats (статистика, total_supply)
 */
export async function fetchCollectionSnapshot(
  slug: string,
  apiKey: string,
  configuredMaxSupply?: string | number
): Promise<CollectionSnapshot> {
  const headers: Record<string, string> = {
    'x-api-key': apiKey,
    'accept': 'application/json'
  };

  const baseUrl = 'https://api.opensea.io/api/v2';

  // 1. Запрос к Drops API (SeaDrop)
  let dropData: OpenSeaDropResponse | null = null;
  let hasActiveDrop = false;

  const dropRes = await fetch(`${baseUrl}/drops/${slug}`, { headers });
  if (dropRes.ok) {
    dropData = (await dropRes.json()) as OpenSeaDropResponse;
    hasActiveDrop = true;
  } else if (dropRes.status === 404) {
    // Коллекция не использует SeaDrop или дроп не настроен в OpenSea Studio
    hasActiveDrop = false;
  } else if (dropRes.status === 429) {
    throw new Error('Превышен лимит запросов OpenSea API (429 Rate Limit Exceeded)');
  } else if (dropRes.status === 401 || dropRes.status === 403) {
    throw new Error(`Ошибка авторизации OpenSea API (${dropRes.status} Invalid API Key)`);
  } else if (dropRes.status >= 500) {
    throw new Error(`Сервер OpenSea недоступен при запросе Drops (HTTP ${dropRes.status})`);
  } else {
    console.warn(`[OpenSea API] Drops request returned status ${dropRes.status}`);
  }

  // 2. Запрос к Collections API (метаданные)
  const collRes = await fetch(`${baseUrl}/collections/${slug}`, { headers });
  if (!collRes.ok) {
    if (collRes.status === 404) {
      throw new Error(`Коллекция "${slug}" не найдена на OpenSea (404 Not Found)`);
    } else if (collRes.status === 429) {
      throw new Error('Превышен лимит запросов OpenSea API (429 Rate Limit Exceeded)');
    } else if (collRes.status === 401 || collRes.status === 403) {
      throw new Error(`Ошибка авторизации OpenSea API (${collRes.status} Invalid API Key)`);
    } else if (collRes.status >= 500) {
      throw new Error(`Сервер OpenSea недоступен при запросе метаданных (HTTP ${collRes.status})`);
    } else {
      throw new Error(`Ошибка запроса коллекции OpenSea (HTTP ${collRes.status})`);
    }
  }
  const collectionData = (await collRes.json()) as OpenSeaCollectionResponse;

  // 3. Запрос к Stats API (total_supply, floor_price)
  let statsData: OpenSeaStatsResponse = {};
  const statsRes = await fetch(`${baseUrl}/collections/${slug}/stats`, { headers });
  if (statsRes.ok) {
    statsData = (await statsRes.json()) as OpenSeaStatsResponse;
  } else if (statsRes.status === 429) {
    throw new Error('Превышен лимит запросов OpenSea Stats API (429 Rate Limit Exceeded)');
  } else if (statsRes.status >= 500) {
    throw new Error(`Сервер OpenSea недоступен при запросе статистики (HTTP ${statsRes.status})`);
  } else {
    console.warn(`[OpenSea API] Collection stats request returned status ${statsRes.status}`);
  }

  // Обработка стадий
  const stagesMap = new Map<string, DropStage>();

  if (dropData?.stages && Array.isArray(dropData.stages)) {
    for (const s of dropData.stages) {
      const normalized = normalizeStage(s);
      stagesMap.set(normalized.name, normalized);
    }
  }

  let activeStage: DropStage | null = null;
  if (dropData?.active_stage) {
    activeStage = normalizeStage(dropData.active_stage, 'Active Stage');
    stagesMap.set(activeStage.name, activeStage);
  }

  let nextStage: DropStage | null = null;
  if (dropData?.next_stage) {
    nextStage = normalizeStage(dropData.next_stage, 'Next Stage');
    stagesMap.set(nextStage.name, nextStage);
  }

  // Сортируем стадии хронологически по start_time для детерминизма
  const sortedStages = Array.from(stagesMap.values()).sort((a, b) => {
    const timeA = a.start_time ? new Date(a.start_time).getTime() : 0;
    const timeB = b.start_time ? new Date(b.start_time).getTime() : 0;
    return timeA - timeB;
  });

  const contractAddress =
    dropData?.contract_address ||
    (collectionData.contracts && collectionData.contracts[0]?.address) ||
    null;

  const chain =
    dropData?.chain ||
    (collectionData.contracts && collectionData.contracts[0]?.chain) ||
    null;

  const totalSupply =
    typeof collectionData.total_supply === 'number'
      ? collectionData.total_supply
      : typeof collectionData.unique_item_count === 'number'
      ? collectionData.unique_item_count
      : typeof statsData.total_supply === 'number'
      ? statsData.total_supply
      : typeof dropData?.total_supply === 'number'
      ? dropData.total_supply
      : null;

  let maxSupply: number | null = null;
  if (typeof dropData?.max_supply === 'number') {
    maxSupply = dropData.max_supply;
  } else if (typeof collectionData.max_supply === 'number') {
    maxSupply = collectionData.max_supply;
  } else if (configuredMaxSupply !== undefined && configuredMaxSupply !== null) {
    const parsed = Number(configuredMaxSupply);
    if (!isNaN(parsed) && parsed > 0) maxSupply = parsed;
  } else if (slug === 'rare-friends-genesis') {
    maxSupply = 1024;
  }

  const remainingSupply =
    maxSupply !== null && totalSupply !== null
      ? Math.max(0, maxSupply - totalSupply)
      : null;

  const floorPrice = statsData.total?.floor_price ?? null;
  const floorPriceSymbol = statsData.total?.floor_price_symbol ?? 'ETH';

  return {
    slug,
    name: collectionData.name || dropData?.collection_name || slug,
    description: collectionData.description || null,
    image_url: collectionData.image_url || dropData?.image_url || null,
    opensea_url: dropData?.opensea_url || `https://opensea.io/collection/${slug}`,
    chain,
    contract_address: contractAddress,
    total_supply: totalSupply,
    max_supply: maxSupply,
    remaining_supply: remainingSupply,
    num_owners: statsData.total?.num_owners ?? null,
    floor_price: floorPrice,
    floor_price_symbol: floorPriceSymbol,
    has_active_drop: hasActiveDrop,
    is_minting: Boolean(dropData?.is_minting),
    active_stage: activeStage,
    next_stage: nextStage,
    stages: sortedStages,
    last_updated: new Date().toISOString()
  };
}
