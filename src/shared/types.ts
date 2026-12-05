export type WalletKind = 'generated' | 'watched';

export interface Trc20Wallet {
  id: string;
  label: string;
  address: string;
  hexAddress: string;
  kind: WalletKind;
  role: 'primary_payout' | 'cold_reserve' | 'ops_gas' | 'custom';
  encryptedOrLocalPrivKey?: string;
  createdAt: string;
  // Live on-chain cached snapshot (fetched from TRON mainnet RPC/TronGrid)
  onChain: {
    trxBalance: number;
    usdtBalance: number;
    bandwidthRemaining: number;
    bandwidthLimit: number;
    energyRemaining: number;
    energyLimit: number;
    activated: boolean;
    lastSyncedAt: string | null;
    syncSource: 'trongrid' | 'tronscan' | 'offline';
  };
  // Local accrued mining pool ledger balance awaiting or settled to this wallet
  miningBalanceUsdt: number;
  totalSettledUsdt: number;
}

export type RigAlgorithm = 'SHA-256' | 'EtHash' | 'Scrypt' | 'kHeavyHash' | 'RandomX';
export type ServerStatus = 'running' | 'paused' | 'maintenance';
export type PowerProfile = 'balanced' | 'overclock' | 'efficiency';

export interface MiningServerNode {
  id: string;
  name: string;
  region: string;
  ipAddress: string;
  algorithm: RigAlgorithm;
  hardwareModel: string;
  status: ServerStatus;
  powerProfile: PowerProfile;
  hashrate: number; // Current numeric value
  hashrateUnit: 'TH/s' | 'GH/s' | 'MH/s' | 'kH/s';
  powerWatts: number;
  temperatureC: number;
  acceptedShares: number;
  rejectedShares: number;
  uptimeHours: number;
  dailyYieldUsdt: number;
  unpaidPoolUsdt: number;
  poolEndpoint: string;
  assignedWalletId: string;
  autoPayoutThresholdUsdt: number;
  lastShareAt: string;
}

export interface PayoutRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerMode: 'threshold' | 'daily_utc';
  thresholdUsdt: number;
  minTrxGasReserve: number;
  allocations: {
    walletId: string;
    percentage: number;
  }[];
  lastExecutedAt: string | null;
}

export interface LedgerTransaction {
  id: string;
  txHash: string;
  timestamp: string;
  type: 'pool_settlement' | 'trc20_transfer' | 'onchain_inflow' | 'onchain_outflow';
  token: 'USDT-TRC20' | 'TRX';
  amount: number;
  feeTrx: number;
  energyUsed: number;
  fromAddress: string;
  toAddress: string;
  walletId?: string;
  serverId?: string;
  status: 'confirmed' | 'pending' | 'simulated';
  note: string;
}

export interface NetworkTelemetry {
  blockHeight: number;
  trxPriceUsd: number;
  usdtPriceUsd: number;
  energyUnitSun: number;
  estimatedUsdtTransferEnergy: number;
  estimatedUsdtTransferFeeTrx: number;
  estimatedUsdtTransferFeeTrxUnactivated: number;
  lastUpdated: string;
  source: 'live' | 'fallback';
}

export interface VaultState {
  wallets: Trc20Wallet[];
  servers: MiningServerNode[];
  payoutRules: PayoutRule[];
  transactions: LedgerTransaction[];
}
