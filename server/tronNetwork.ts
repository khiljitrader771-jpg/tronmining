import { isValidTronAddress, USDT_TRC20_CONTRACT } from '../src/lib/tronCrypto.ts';
import type { LedgerTransaction, NetworkTelemetry } from '../src/shared/types.ts';

export interface OnChainAccountSnapshot {
  trxBalance: number;
  usdtBalance: number;
  bandwidthRemaining: number;
  bandwidthLimit: number;
  energyRemaining: number;
  energyLimit: number;
  activated: boolean;
  lastSyncedAt: string;
  syncSource: 'trongrid' | 'tronscan' | 'offline';
  recentTransfers: LedgerTransaction[];
}

const DEFAULT_TELEMETRY: NetworkTelemetry = {
  blockHeight: 68_420_115,
  trxPriceUsd: 0.245,
  usdtPriceUsd: 1.0,
  energyUnitSun: 420,
  estimatedUsdtTransferEnergy: 64_285,
  estimatedUsdtTransferFeeTrx: 13.78,
  estimatedUsdtTransferFeeTrxUnactivated: 27.64,
  lastUpdated: new Date().toISOString(),
  source: 'fallback',
};

let telemetryCache: { data: NetworkTelemetry; fetchedAt: number } | null = null;

export async function fetchNetworkTelemetry(force = false): Promise<NetworkTelemetry> {
  const now = Date.now();
  if (!force && telemetryCache && now - telemetryCache.fetchedAt < 30_000) {
    return telemetryCache.data;
  }

  let blockHeight = DEFAULT_TELEMETRY.blockHeight;
  let trxPriceUsd = DEFAULT_TELEMETRY.trxPriceUsd;
  let usdtPriceUsd = 1.0;
  let source: 'live' | 'fallback' = 'fallback';

  try {
    const [blockRes, priceRes] = await Promise.allSettled([
      fetch('https://api.trongrid.io/wallet/getnowblock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(4500),
      }),
      fetch(
        'https://api.coingecko.com/api/v3/simple/price?ids=tron,tether&vs_currencies=usd',
        { signal: AbortSignal.timeout(4500) }
      ),
    ]);

    if (blockRes.status === 'fulfilled' && blockRes.value.ok) {
      const blockJson = (await blockRes.value.json()) as {
        block_header?: { raw_data?: { number?: number } };
      };
      const num = blockJson?.block_header?.raw_data?.number;
      if (typeof num === 'number' && num > 0) {
        blockHeight = num;
        source = 'live';
      }
    }

    if (priceRes.status === 'fulfilled' && priceRes.value.ok) {
      const priceJson = (await priceRes.value.json()) as {
        tron?: { usd?: number };
        tether?: { usd?: number };
      };
      if (typeof priceJson?.tron?.usd === 'number') {
        trxPriceUsd = priceJson.tron.usd;
        source = 'live';
      }
      if (typeof priceJson?.tether?.usd === 'number') {
        usdtPriceUsd = priceJson.tether.usd;
      }
    }
  } catch {
    // Graceful fallback when external RPC is unreachable
  }

  const energyUnitSun = 420;
  const estimatedUsdtTransferEnergy = 32_000;
  const estimatedUsdtTransferFeeTrx = Number(
    ((estimatedUsdtTransferEnergy * energyUnitSun) / 1_000_000 + 0.345).toFixed(2)
  );
  const estimatedUsdtTransferFeeTrxUnactivated = Number(
    ((65_000 * energyUnitSun) / 1_000_000 + 0.345).toFixed(2)
  );

  const data: NetworkTelemetry = {
    blockHeight,
    trxPriceUsd,
    usdtPriceUsd,
    energyUnitSun,
    estimatedUsdtTransferEnergy,
    estimatedUsdtTransferFeeTrx,
    estimatedUsdtTransferFeeTrxUnactivated,
    lastUpdated: new Date().toISOString(),
    source,
  };

  telemetryCache = { data, fetchedAt: now };
  return data;
}

export async function syncTronAddressOnChain(
  address: string
): Promise<OnChainAccountSnapshot> {
  if (!isValidTronAddress(address)) {
    throw new Error('Invalid TRC20 Base58Check address.');
  }

  const nowIso = new Date().toISOString();

  try {
    const [acctRes, resourceRes, trc20Res] = await Promise.allSettled([
      fetch(`https://api.trongrid.io/v1/accounts/${encodeURIComponent(address)}`, {
        signal: AbortSignal.timeout(5000),
      }),
      fetch('https://api.trongrid.io/wallet/getaccountresource', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, visible: true }),
        signal: AbortSignal.timeout(5000),
      }),
      fetch(
        `https://api.trongrid.io/v1/accounts/${encodeURIComponent(address)}/transactions/trc20?limit=12&contract_address=${USDT_TRC20_CONTRACT}`,
        { signal: AbortSignal.timeout(5000) }
      ),
    ]);

    if (acctRes.status === 'fulfilled' && acctRes.value.ok) {
      const acctJson = (await acctRes.value.json()) as {
        success?: boolean;
        data?: Array<{
          balance?: number;
          trc20?: Array<Record<string, string>>;
        }>;
      };

      const accountRow = acctJson.data?.[0];
      const activated = Boolean(accountRow);
      const trxBalance = accountRow?.balance ? Number((accountRow.balance / 1_000_000).toFixed(6)) : 0;

      let usdtBalance = 0;
      if (accountRow?.trc20) {
        for (const tokenMap of accountRow.trc20) {
          const rawUsdt = tokenMap[USDT_TRC20_CONTRACT];
          if (rawUsdt !== undefined) {
            usdtBalance = Number((Number(rawUsdt) / 1_000_000).toFixed(4));
            break;
          }
        }
      }

      let bandwidthLimit = 600;
      let bandwidthRemaining = 600;
      let energyLimit = 0;
      let energyRemaining = 0;

      if (resourceRes.status === 'fulfilled' && resourceRes.value.ok) {
        const resJson = (await resourceRes.value.json()) as {
          freeNetLimit?: number;
          freeNetUsed?: number;
          NetLimit?: number;
          NetUsed?: number;
          EnergyLimit?: number;
          EnergyUsed?: number;
        };
        const totalNetLimit = (resJson.freeNetLimit ?? 600) + (resJson.NetLimit ?? 0);
        const totalNetUsed = (resJson.freeNetUsed ?? 0) + (resJson.NetUsed ?? 0);
        bandwidthLimit = totalNetLimit;
        bandwidthRemaining = Math.max(0, totalNetLimit - totalNetUsed);
        energyLimit = resJson.EnergyLimit ?? 0;
        energyRemaining = Math.max(0, energyLimit - (resJson.EnergyUsed ?? 0));
      }

      const recentTransfers: LedgerTransaction[] = [];
      if (trc20Res.status === 'fulfilled' && trc20Res.value.ok) {
        const txJson = (await trc20Res.value.json()) as {
          data?: Array<{
            transaction_id: string;
            block_timestamp: number;
            from: string;
            to: string;
            value: string;
          }>;
        };
        for (const item of txJson.data ?? []) {
          const amount = Number((Number(item.value) / 1_000_000).toFixed(4));
          const isIncoming = item.to === address;
          recentTransfers.push({
            id: `onchain_${item.transaction_id}`,
            txHash: item.transaction_id,
            timestamp: new Date(item.block_timestamp).toISOString(),
            type: isIncoming ? 'onchain_inflow' : 'onchain_outflow',
            token: 'USDT-TRC20',
            amount,
            feeTrx: 0,
            energyUsed: 0,
            fromAddress: item.from,
            toAddress: item.to,
            status: 'confirmed',
            note: isIncoming ? 'On-chain USDT-TRC20 deposit' : 'On-chain USDT-TRC20 transfer',
          });
        }
      }

      return {
        trxBalance,
        usdtBalance,
        bandwidthRemaining,
        bandwidthLimit,
        energyRemaining,
        energyLimit,
        activated,
        lastSyncedAt: nowIso,
        syncSource: 'trongrid',
        recentTransfers,
      };
    }
  } catch {
    // Try secondary fallback below
  }

  // Fallback to TronScan public API
  try {
    const scanRes = await fetch(
      `https://apilist.tronscanapi.com/api/accountv2?address=${encodeURIComponent(address)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (scanRes.ok) {
      const scanJson = (await scanRes.json()) as {
        balance?: number;
        activated?: boolean;
        bandwidth?: { freeNetRemaining?: number; freeNetLimit?: number; energyRemaining?: number; energyLimit?: number };
        trc20token_balances?: Array<{ tokenId?: string; balance?: string; tokenDecimal?: number }>;
      };
      const usdtEntry = scanJson.trc20token_balances?.find(
        (t) => t.tokenId === USDT_TRC20_CONTRACT
      );
      const decimals = usdtEntry?.tokenDecimal ?? 6;
      const usdtBalance = usdtEntry?.balance
        ? Number((Number(usdtEntry.balance) / Math.pow(10, decimals)).toFixed(4))
        : 0;
      const trxBalance = scanJson.balance ? Number((scanJson.balance / 1_000_000).toFixed(6)) : 0;

      return {
        trxBalance,
        usdtBalance,
        bandwidthRemaining: scanJson.bandwidth?.freeNetRemaining ?? 600,
        bandwidthLimit: scanJson.bandwidth?.freeNetLimit ?? 600,
        energyRemaining: scanJson.bandwidth?.energyRemaining ?? 0,
        energyLimit: scanJson.bandwidth?.energyLimit ?? 0,
        activated: Boolean(scanJson.activated),
        lastSyncedAt: nowIso,
        syncSource: 'tronscan',
        recentTransfers: [],
      };
    }
  } catch {
    // Offline fallback
  }

  return {
    trxBalance: 0,
    usdtBalance: 0,
    bandwidthRemaining: 600,
    bandwidthLimit: 600,
    energyRemaining: 0,
    energyLimit: 0,
    activated: false,
    lastSyncedAt: nowIso,
    syncSource: 'offline',
    recentTransfers: [],
  };
}
