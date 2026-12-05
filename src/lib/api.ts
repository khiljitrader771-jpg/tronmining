import type {
  LedgerTransaction,
  MiningServerNode,
  NetworkTelemetry,
  PayoutRule,
  PowerProfile,
  RigAlgorithm,
  ServerStatus,
  Trc20Wallet,
  VaultState,
} from '../shared/types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export const vaultApi = {
  getState: () => request<{ state: VaultState; network: NetworkTelemetry }>('/api/state'),

  refreshNetwork: () => request<NetworkTelemetry>('/api/network?force=1'),

  tick: () => request<{ state: VaultState }>('/api/tick', { method: 'POST' }),

  generateWallet: (payload: { label: string; role: Trc20Wallet['role'] }) =>
    request<{ wallet: Trc20Wallet; state: VaultState }>('/api/wallets/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  watchWallet: (payload: { label: string; address: string; role: Trc20Wallet['role'] }) =>
    request<{ wallet: Trc20Wallet; state: VaultState }>('/api/wallets/watch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importPrivateKey: (payload: {
    label: string;
    privateKeyHex: string;
    role: Trc20Wallet['role'];
  }) =>
    request<{ wallet: Trc20Wallet; state: VaultState }>('/api/wallets/import-key', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncWallet: (walletId: string) =>
    request<{ wallet: Trc20Wallet; state: VaultState }>(`/api/wallets/${walletId}/sync`, {
      method: 'POST',
    }),

  deleteWallet: (walletId: string) =>
    request<{ state: VaultState }>(`/api/wallets/${walletId}`, { method: 'DELETE' }),

  depositUsdt: (payload: {
    walletId: string;
    amount: number;
    sourceAddress?: string;
    txHash?: string;
    note?: string;
  }) =>
    request<{ transaction: LedgerTransaction; state: VaultState }>('/api/wallets/deposit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  transferUsdt: (payload: {
    fromWalletId: string;
    toAddress: string;
    amount: number;
    note?: string;
  }) =>
    request<{ transaction: LedgerTransaction; state: VaultState }>('/api/wallets/transfer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addServer: (payload: {
    name: string;
    region: string;
    algorithm: RigAlgorithm;
    hardwareModel: string;
    hashrate: number;
    hashrateUnit: MiningServerNode['hashrateUnit'];
    powerWatts: number;
    dailyYieldUsdt: number;
    poolEndpoint: string;
    assignedWalletId: string;
    autoPayoutThresholdUsdt: number;
  }) =>
    request<{ server: MiningServerNode; state: VaultState }>('/api/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateServer: (
    serverId: string,
    patch: {
      status?: ServerStatus;
      powerProfile?: PowerProfile;
      assignedWalletId?: string;
      autoPayoutThresholdUsdt?: number;
    }
  ) =>
    request<{ server: MiningServerNode; state: VaultState }>(`/api/servers/${serverId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteServer: (serverId: string) =>
    request<{ state: VaultState }>(`/api/servers/${serverId}`, { method: 'DELETE' }),

  sweepServer: (serverId: string) =>
    request<{ transaction: LedgerTransaction; state: VaultState }>(
      `/api/servers/${serverId}/sweep`,
      { method: 'POST' }
    ),

  sweepAll: () =>
    request<{ transactions: LedgerTransaction[]; state: VaultState }>(
      '/api/servers/sweep-all',
      { method: 'POST' }
    ),

  togglePayoutRule: (ruleId: string, enabled: boolean) =>
    request<{ rule: PayoutRule; state: VaultState }>(`/api/payout-rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
};
