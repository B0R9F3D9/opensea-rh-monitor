export interface Env {
  MONITOR_KV: KVNamespace;
  OPENSEA_API_KEY: string;
  DISCORD_BOT_TOKEN: string;
  DISCORD_PUBLIC_KEY: string;
  DISCORD_APPLICATION_ID: string;
  DISCORD_THREAD_ID: string;
  COLLECTION_SLUG?: string;
  MAX_SUPPLY?: string;
}

export interface DropStage {
  uuid: string;
  name: string;
  stage_type: string;
  start_time: string | null;
  end_time: string | null;
  price_raw: string;
  price_formatted: string;
  max_per_wallet: number | string | null;
}

export interface CollectionSnapshot {
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  opensea_url: string;
  chain: string | null;
  contract_address: string | null;
  total_supply: number | null;
  max_supply: number | null;
  remaining_supply: number | null;
  num_owners: number | null;
  floor_price: number | null;
  floor_price_symbol: string | null;
  has_active_drop: boolean;
  is_minting: boolean;
  active_stage: DropStage | null;
  next_stage: DropStage | null;
  stages: DropStage[];
  last_updated: string;
}

export interface DiffItem {
  field: string;
  oldValue: string;
  newValue: string;
  description: string;
  critical: boolean;
}

export interface OpenSeaDropStageRaw {
  uuid?: string;
  label?: string;
  name?: string;
  stage_type?: string;
  start_time?: string;
  end_time?: string;
  price?: string;
  price_currency_address?: string;
  max_per_wallet?: number | string;
}

export interface OpenSeaDropResponse {
  collection_name?: string;
  collection_slug?: string;
  contract_address?: string;
  chain?: string;
  drop_type?: string;
  image_url?: string;
  is_minting?: boolean;
  opensea_url?: string;
  total_supply?: number;
  max_supply?: number;
  active_stage?: OpenSeaDropStageRaw | null;
  next_stage?: OpenSeaDropStageRaw | null;
  stages?: OpenSeaDropStageRaw[];
}

export interface OpenSeaCollectionResponse {
  collection?: string;
  name?: string;
  description?: string;
  image_url?: string;
  opensea_url?: string;
  project_url?: string;
  discord_url?: string;
  twitter_username?: string;
  total_supply?: number;
  unique_item_count?: number;
  max_supply?: number;
  contracts?: Array<{
    address: string;
    chain: string;
  }>;
}

export interface OpenSeaStatsResponse {
  total?: {
    volume?: number;
    sales?: number;
    floor_price?: number;
    floor_price_symbol?: string;
    num_owners?: number;
  };
  total_supply?: number;
}
