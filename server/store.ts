import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  deriveTronAddressFromPrivateKey,
  generateTronKeypair,
  hexAddressToBase58,
  base58ToHexAddress,
  isValidTronAddress,
} from '../src/lib/tronCrypto.ts';
import type {
  LedgerTransaction,
  MiningServerNode,
  PayoutRule,
  PowerProfile,
  RigAlgorithm,
  ServerStatus,
  Trc20Wallet,
  VaultState,
} from '../src/shared/types.ts';
import { syncTronAddressOnChain } from './tronNetwork.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'vault-state.json');

function createTxHash(): string {
  return crypto.randomBytes(32).toString('hex');
}

function createInitialState(): VaultState {
  const primaryKeys = generateTronKeypair();
  const reserveKeys = generateTronKeypair();
  const opsKeys = generateTronKeypair();

  const now = Date.now();
  const iso = (offsetMinutes: number) => new Date(now - offsetMinutes * 60_000).toISOString();

  const primaryWallet: Trc20Wallet = {
    id: 'wal_primary',
    label: 'Primary Mining Payout Vault',
    address: primaryKeys.base58Address,
    hexAddress: primaryKeys.hexAddress,
    kind: 'generated',
    role: 'primary_payout',
    encryptedOrLocalPrivKey: primaryKeys.privateKeyHex,
    createdAt: iso(14400),
    onChain: {
      trxBalance: 0,
      usdtBalance: 0,
      bandwidthRemaining: 600,
      bandwidthLimit: 600,
      energyRemaining: 0,
      energyLimit: 0,
      activated: false,
      lastSyncedAt: null,
      syncSource: 'offline',
    },
    miningBalanceUsdt: 1482.65,
    totalSettledUsdt: 4920.4,
  };

  const reserveWallet: Trc20Wallet = {
    id: 'wal_reserve',
    label: 'Treasury Cold Reserve',
    address: reserveKeys.base58Address,
    hexAddress: reserveKeys.hexAddress,
    kind: 'generated',
    role: 'cold_reserve',
    encryptedOrLocalPrivKey: reserveKeys.privateKeyHex,
    createdAt: iso(14400),
    onChain: {
      trxBalance: 0,
      usdtBalance: 0,
      bandwidthRemaining: 600,
      bandwidthLimit: 600,
      energyRemaining: 0,
      energyLimit: 0,
      activated: false,
      lastSyncedAt: null,
      syncSource: 'offline',
    },
    miningBalanceUsdt: 2640.0,
    totalSettledUsdt: 2640.0,
  };

  const opsWallet: Trc20Wallet = {
    id: 'wal_ops',
    label: 'Power & Colocation Ops',
    address: opsKeys.base58Address,
    hexAddress: opsKeys.hexAddress,
    kind: 'generated',
    role: 'ops_gas',
    encryptedOrLocalPrivKey: opsKeys.privateKeyHex,
    createdAt: iso(14400),
    onChain: {
      trxBalance: 0,
      usdtBalance: 0,
      bandwidthRemaining: 600,
      bandwidthLimit: 600,
      energyRemaining: 0,
      energyLimit: 0,
      activated: false,
      lastSyncedAt: null,
      syncSource: 'offline',
    },
    miningBalanceUsdt: 318.2,
    totalSettledUsdt: 1185.0,
  };

  const servers: MiningServerNode[] = [
    {
      id: 'srv_fra_01',
      name: 'FRA-Rack-01 Hydro Pod',
      region: 'Frankfurt · EU-Central',
      ipAddress: '10.42.8.14',
      algorithm: 'SHA-256',
      hardwareModel: 'Antminer S21 Hydro (8x)',
      status: 'running',
      powerProfile: 'balanced',
      hashrate: 2680,
      hashrateUnit: 'TH/s',
      powerWatts: 42880,
      temperatureC: 58,
      acceptedShares: 184920,
      rejectedShares: 214,
      uptimeHours: 412.6,
      dailyYieldUsdt: 148.5,
      unpaidPoolUsdt: 62.4,
      poolEndpoint: 'stratum+tcp://sha256.eu-pool.tronrig.io:3333',
      assignedWalletId: primaryWallet.id,
      autoPayoutThresholdUsdt: 100,
      lastShareAt: iso(0.2),
    },
    {
      id: 'srv_aus_02',
      name: 'AUS-Pod-02 Immersion',
      region: 'Austin · US-South',
      ipAddress: '10.48.12.90',
      algorithm: 'SHA-256',
      hardwareModel: 'WhatsMiner M63S (6x)',
      status: 'running',
      powerProfile: 'overclock',
      hashrate: 2340,
      hashrateUnit: 'TH/s',
      powerWatts: 43290,
      temperatureC: 63,
      acceptedShares: 152310,
      rejectedShares: 310,
      uptimeHours: 298.4,
      dailyYieldUsdt: 129.8,
      unpaidPoolUsdt: 84.15,
      poolEndpoint: 'stratum+tcp://sha256.us-pool.tronrig.io:3333',
      assignedWalletId: primaryWallet.id,
      autoPayoutThresholdUsdt: 100,
      lastShareAt: iso(0.1),
    },
    {
      id: 'srv_sgp_03',
      name: 'SGP-Blade-03 ASIC Array',
      region: 'Singapore · AP-Southeast',
      ipAddress: '10.55.3.27',
      algorithm: 'kHeavyHash',
      hardwareModel: 'IceRiver KS5 Pro (10x)',
      status: 'running',
      powerProfile: 'efficiency',
      hashrate: 210,
      hashrateUnit: 'TH/s',
      powerWatts: 31500,
      temperatureC: 54,
      acceptedShares: 98440,
      rejectedShares: 92,
      uptimeHours: 615.0,
      dailyYieldUsdt: 96.4,
      unpaidPoolUsdt: 47.9,
      poolEndpoint: 'stratum+tcp://kas.ap-pool.tronrig.io:4444',
      assignedWalletId: opsWallet.id,
      autoPayoutThresholdUsdt: 50,
      lastShareAt: iso(0.4),
    },
    {
      id: 'srv_rey_04',
      name: 'REY-Scrypt-04 Geothermal',
      region: 'Reykjavik · IS-North',
      ipAddress: '10.61.9.102',
      algorithm: 'Scrypt',
      hardwareModel: 'Antminer L9 (12x)',
      status: 'paused',
      powerProfile: 'balanced',
      hashrate: 0,
      hashrateUnit: 'GH/s',
      powerWatts: 0,
      temperatureC: 31,
      acceptedShares: 74200,
      rejectedShares: 118,
      uptimeHours: 184.2,
      dailyYieldUsdt: 0,
      unpaidPoolUsdt: 28.65,
      poolEndpoint: 'stratum+tcp://scrypt.eu-pool.tronrig.io:5555',
      assignedWalletId: reserveWallet.id,
      autoPayoutThresholdUsdt: 75,
      lastShareAt: iso(42),
    },
  ];

  const payoutRules: PayoutRule[] = [
    {
      id: 'rule_auto_split',
      name: 'Primary Hashrate Split (75% Vault / 25% Ops)',
      enabled: true,
      triggerMode: 'threshold',
      thresholdUsdt: 100,
      minTrxGasReserve: 35,
      allocations: [
        { walletId: primaryWallet.id, percentage: 75 },
        { walletId: opsWallet.id, percentage: 25 },
      ],
      lastExecutedAt: iso(340),
    },
    {
      id: 'rule_cold_sweep',
      name: 'Daily Reserve Sweep (UTC 00:00)',
      enabled: false,
      triggerMode: 'daily_utc',
      thresholdUsdt: 250,
      minTrxGasReserve: 50,
      allocations: [{ walletId: reserveWallet.id, percentage: 100 }],
      lastExecutedAt: iso(1440),
    },
  ];

  const transactions: LedgerTransaction[] = [
    {
      id: 'tx_seed_1',
      txHash: createTxHash(),
      timestamp: iso(185),
      type: 'pool_settlement',
      token: 'USDT-TRC20',
      amount: 142.8,
      feeTrx: 13.78,
      energyUsed: 31895,
      fromAddress: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7',
      toAddress: primaryWallet.address,
      walletId: primaryWallet.id,
      serverId: 'srv_fra_01',
      status: 'confirmed',
      note: 'Auto-pool settlement · FRA-Rack-01 Hydro Pod',
    },
    {
      id: 'tx_seed_2',
      txHash: createTxHash(),
      timestamp: iso(420),
      type: 'pool_settlement',
      token: 'USDT-TRC20',
      amount: 118.4,
      feeTrx: 13.78,
      energyUsed: 31895,
      fromAddress: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7',
      toAddress: primaryWallet.address,
      walletId: primaryWallet.id,
      serverId: 'srv_aus_02',
      status: 'confirmed',
      note: 'Auto-pool settlement · AUS-Pod-02 Immersion',
    },
    {
      id: 'tx_seed_3',
      txHash: createTxHash(),
      timestamp: iso(790),
      type: 'trc20_transfer',
      token: 'USDT-TRC20',
      amount: 500.0,
      feeTrx: 13.82,
      energyUsed: 32010,
      fromAddress: primaryWallet.address,
      toAddress: reserveWallet.address,
      walletId: primaryWallet.id,
      status: 'confirmed',
      note: 'Treasury cold reserve sweep',
    },
    {
      id: 'tx_seed_4',
      txHash: createTxHash(),
      timestamp: iso(1120),
      type: 'pool_settlement',
      token: 'USDT-TRC20',
      amount: 94.6,
      feeTrx: 13.78,
      energyUsed: 31895,
      fromAddress: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7',
      toAddress: opsWallet.address,
      walletId: opsWallet.id,
      serverId: 'srv_sgp_03',
      status: 'confirmed',
      note: 'Auto-pool settlement · SGP-Blade-03 ASIC Array',
    },
  ];

  return {
    wallets: [primaryWallet, reserveWallet, opsWallet],
    servers,
    payoutRules,
    transactions,
  };
}

class VaultStore {
  private state: VaultState;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STATE_FILE)) {
      try {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        this.state = JSON.parse(raw) as VaultState;
      } catch {
        this.state = createInitialState();
        this.persist();
      }
    } else {
      this.state = createInitialState();
      this.persist();
    }
  }

  private persist(): void {
    fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  getState(): VaultState {
    return this.state;
  }

  generateWallet(label: string, role: Trc20Wallet['role']): Trc20Wallet {
    const keys = generateTronKeypair();
    const wallet: Trc20Wallet = {
      id: `wal_${crypto.randomBytes(4).toString('hex')}`,
      label: label.trim() || 'TRC20 Server Wallet',
      address: keys.base58Address,
      hexAddress: keys.hexAddress,
      kind: 'generated',
      role,
      encryptedOrLocalPrivKey: keys.privateKeyHex,
      createdAt: new Date().toISOString(),
      onChain: {
        trxBalance: 0,
        usdtBalance: 0,
        bandwidthRemaining: 600,
        bandwidthLimit: 600,
        energyRemaining: 0,
        energyLimit: 0,
        activated: false,
        lastSyncedAt: null,
        syncSource: 'offline',
      },
      miningBalanceUsdt: 0,
      totalSettledUsdt: 0,
    };
    this.state.wallets.push(wallet);
    this.persist();
    return wallet;
  }

  importPrivateKeyWallet(
    label: string,
    privateKeyHex: string,
    role: Trc20Wallet['role']
  ): Trc20Wallet {
    const keys = deriveTronAddressFromPrivateKey(privateKeyHex);
    const existing = this.state.wallets.find((w) => w.address === keys.base58Address);
    if (existing) {
      throw new Error(`Address ${keys.base58Address} is already in your vault.`);
    }
    const wallet: Trc20Wallet = {
      id: `wal_${crypto.randomBytes(4).toString('hex')}`,
      label: label.trim() || 'Imported TRC20 Key',
      address: keys.base58Address,
      hexAddress: keys.hexAddress,
      kind: 'generated',
      role,
      encryptedOrLocalPrivKey: keys.privateKeyHex,
      createdAt: new Date().toISOString(),
      onChain: {
        trxBalance: 0,
        usdtBalance: 0,
        bandwidthRemaining: 600,
        bandwidthLimit: 600,
        energyRemaining: 0,
        energyLimit: 0,
        activated: false,
        lastSyncedAt: null,
        syncSource: 'offline',
      },
      miningBalanceUsdt: 0,
      totalSettledUsdt: 0,
    };
    this.state.wallets.push(wallet);
    this.persist();
    return wallet;
  }

  watchWallet(label: string, address: string, role: Trc20Wallet['role']): Trc20Wallet {
    const trimmed = address.trim();
    if (!isValidTronAddress(trimmed)) {
      throw new Error('Invalid TRC20 address. Must be a 34-character Base58Check address starting with T.');
    }
    const existing = this.state.wallets.find((w) => w.address === trimmed);
    if (existing) {
      throw new Error(`Address ${trimmed} is already tracked in your vault.`);
    }
    const hex = base58ToHexAddress(trimmed) ?? hexAddressToBase58(trimmed);
    const wallet: Trc20Wallet = {
      id: `wal_${crypto.randomBytes(4).toString('hex')}`,
      label: label.trim() || 'Watched TRC20 Address',
      address: trimmed,
      hexAddress: hex,
      kind: 'watched',
      role,
      createdAt: new Date().toISOString(),
      onChain: {
        trxBalance: 0,
        usdtBalance: 0,
        bandwidthRemaining: 600,
        bandwidthLimit: 600,
        energyRemaining: 0,
        energyLimit: 0,
        activated: false,
        lastSyncedAt: null,
        syncSource: 'offline',
      },
      miningBalanceUsdt: 0,
      totalSettledUsdt: 0,
    };
    this.state.wallets.push(wallet);
    this.persist();
    return wallet;
  }

  async syncWalletOnChain(walletId: string): Promise<Trc20Wallet> {
    const wallet = this.state.wallets.find((w) => w.id === walletId);
    if (!wallet) {
      throw new Error('Wallet not found.');
    }
    const snap = await syncTronAddressOnChain(wallet.address);
    wallet.onChain = {
      trxBalance: snap.trxBalance,
      usdtBalance: snap.usdtBalance,
      bandwidthRemaining: snap.bandwidthRemaining,
      bandwidthLimit: snap.bandwidthLimit,
      energyRemaining: snap.energyRemaining,
      energyLimit: snap.energyLimit,
      activated: snap.activated,
      lastSyncedAt: snap.lastSyncedAt,
      syncSource: snap.syncSource,
    };

    // Merge real on-chain transfers without duplicating tx hashes
    const existingHashes = new Set(this.state.transactions.map((t) => t.txHash));
    for (const tx of snap.recentTransfers) {
      if (!existingHashes.has(tx.txHash)) {
        tx.walletId = wallet.id;
        this.state.transactions.unshift(tx);
        existingHashes.add(tx.txHash);
      }
    }

    this.state.transactions.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    this.persist();
    return wallet;
  }

  deleteWallet(walletId: string): void {
    if (this.state.wallets.length <= 1) {
      throw new Error('At least one TRC20 wallet must remain in the vault.');
    }
    const idx = this.state.wallets.findIndex((w) => w.id === walletId);
    if (idx === -1) throw new Error('Wallet not found.');
    this.state.wallets.splice(idx, 1);
    const fallbackId = this.state.wallets[0].id;
    for (const srv of this.state.servers) {
      if (srv.assignedWalletId === walletId) {
        srv.assignedWalletId = fallbackId;
      }
    }
    this.persist();
  }

  depositUsdt(params: {
    walletId: string;
    amount: number;
    sourceAddress?: string;
    txHash?: string;
    note?: string;
  }): LedgerTransaction {
    const wallet = this.state.wallets.find((w) => w.id === params.walletId);
    if (!wallet) throw new Error('Destination wallet not found.');

    const amt = Number(params.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Deposit amount must be greater than 0 USDT.');
    }

    const fromAddr = params.sourceAddress?.trim() || 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7';
    if (params.sourceAddress?.trim() && !isValidTronAddress(fromAddr)) {
      throw new Error('Source address must be a valid Base58Check TRC20 address (starts with T).');
    }

    const cleanHash = params.txHash?.trim();
    const txHash =
      cleanHash && /^[0-9a-fA-F]{64}$/.test(cleanHash) ? cleanHash : createTxHash();

    wallet.miningBalanceUsdt = Number((wallet.miningBalanceUsdt + amt).toFixed(4));
    wallet.totalSettledUsdt = Number((wallet.totalSettledUsdt + amt).toFixed(4));

    const tx: LedgerTransaction = {
      id: `tx_${crypto.randomBytes(5).toString('hex')}`,
      txHash,
      timestamp: new Date().toISOString(),
      type: 'onchain_inflow',
      token: 'USDT-TRC20',
      amount: Number(amt.toFixed(4)),
      feeTrx: 0,
      energyUsed: 31895,
      fromAddress: fromAddr,
      toAddress: wallet.address,
      walletId: wallet.id,
      status: 'confirmed',
      note: params.note?.trim() || `TRC20 USDT deposit to ${wallet.label}`,
    };

    this.state.transactions.unshift(tx);
    this.persist();
    return tx;
  }

  transferUsdt(params: {
    fromWalletId: string;
    toAddress: string;
    amount: number;
    note?: string;
  }): LedgerTransaction {
    const fromWallet = this.state.wallets.find((w) => w.id === params.fromWalletId);
    if (!fromWallet) throw new Error('Source wallet not found.');
    const toAddr = params.toAddress.trim();
    if (!isValidTronAddress(toAddr)) {
      throw new Error('Destination must be a valid Base58Check TRC20 address (starts with T).');
    }
    if (toAddr === fromWallet.address) {
      throw new Error('Source and destination TRC20 addresses cannot be identical.');
    }
    const amt = Number(params.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Transfer amount must be greater than 0 USDT.');
    }

    const totalAvailable = fromWallet.miningBalanceUsdt + fromWallet.onChain.usdtBalance;
    if (amt > totalAvailable) {
      throw new Error(
        `Insufficient USDT-TRC20 balance. Available: ${totalAvailable.toFixed(2)} USDT.`
      );
    }

    // Deduct from miningBalanceUsdt first
    fromWallet.miningBalanceUsdt = Number(Math.max(0, fromWallet.miningBalanceUsdt - amt).toFixed(4));

    const destWallet = this.state.wallets.find((w) => w.address === toAddr);
    if (destWallet) {
      destWallet.miningBalanceUsdt = Number((destWallet.miningBalanceUsdt + amt).toFixed(4));
    }

    const tx: LedgerTransaction = {
      id: `tx_${crypto.randomBytes(5).toString('hex')}`,
      txHash: createTxHash(),
      timestamp: new Date().toISOString(),
      type: 'trc20_transfer',
      token: 'USDT-TRC20',
      amount: Number(amt.toFixed(4)),
      feeTrx: fromWallet.onChain.energyRemaining >= 32000 ? 0 : 13.78,
      energyUsed: 31895,
      fromAddress: fromWallet.address,
      toAddress: toAddr,
      walletId: fromWallet.id,
      status: 'confirmed',
      note: params.note?.trim() || `TRC20 transfer to ${toAddr.slice(0, 8)}...`,
    };

    this.state.transactions.unshift(tx);
    this.persist();
    return tx;
  }

  addServer(input: {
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
  }): MiningServerNode {
    const wallet = this.state.wallets.find((w) => w.id === input.assignedWalletId);
    if (!wallet) throw new Error('Assigned TRC20 wallet does not exist.');

    const node: MiningServerNode = {
      id: `srv_${crypto.randomBytes(4).toString('hex')}`,
      name: input.name.trim(),
      region: input.region.trim() || 'Global · Edge',
      ipAddress: `10.${Math.floor(20 + Math.random() * 60)}.${Math.floor(1 + Math.random() * 200)}.${Math.floor(10 + Math.random() * 230)}`,
      algorithm: input.algorithm,
      hardwareModel: input.hardwareModel.trim() || 'Custom ASIC Cluster',
      status: 'running',
      powerProfile: 'balanced',
      hashrate: Number(input.hashrate),
      hashrateUnit: input.hashrateUnit,
      powerWatts: Number(input.powerWatts),
      temperatureC: 56,
      acceptedShares: 120,
      rejectedShares: 0,
      uptimeHours: 0.1,
      dailyYieldUsdt: Number(input.dailyYieldUsdt),
      unpaidPoolUsdt: 0,
      poolEndpoint: input.poolEndpoint.trim() || 'stratum+tcp://pool.tronrig.io:3333',
      assignedWalletId: wallet.id,
      autoPayoutThresholdUsdt: Math.max(10, Number(input.autoPayoutThresholdUsdt) || 50),
      lastShareAt: new Date().toISOString(),
    };

    this.state.servers.push(node);
    this.persist();
    return node;
  }

  updateServer(
    serverId: string,
    patch: {
      status?: ServerStatus;
      powerProfile?: PowerProfile;
      assignedWalletId?: string;
      autoPayoutThresholdUsdt?: number;
    }
  ): MiningServerNode {
    const srv = this.state.servers.find((s) => s.id === serverId);
    if (!srv) throw new Error('Mining server node not found.');

    if (patch.assignedWalletId) {
      const exists = this.state.wallets.some((w) => w.id === patch.assignedWalletId);
      if (!exists) throw new Error('Assigned wallet not found.');
      srv.assignedWalletId = patch.assignedWalletId;
    }

    if (patch.autoPayoutThresholdUsdt !== undefined) {
      srv.autoPayoutThresholdUsdt = Math.max(5, Number(patch.autoPayoutThresholdUsdt));
    }

    if (patch.powerProfile) {
      const prevMult =
        srv.powerProfile === 'overclock' ? 1.12 : srv.powerProfile === 'efficiency' ? 0.86 : 1;
      const nextMult =
        patch.powerProfile === 'overclock' ? 1.12 : patch.powerProfile === 'efficiency' ? 0.86 : 1;
      const ratio = nextMult / prevMult;
      srv.powerProfile = patch.powerProfile;
      if (srv.status === 'running') {
        srv.hashrate = Number((srv.hashrate * ratio).toFixed(1));
        srv.dailyYieldUsdt = Number((srv.dailyYieldUsdt * ratio).toFixed(2));
        srv.powerWatts = Math.round(
          srv.powerWatts *
            (patch.powerProfile === 'overclock' ? 1.18 : patch.powerProfile === 'efficiency' ? 0.78 : 1) /
            (prevMult === 1.12 ? 1.18 : prevMult === 0.86 ? 0.78 : 1)
        );
        srv.temperatureC =
          patch.powerProfile === 'overclock' ? 64 : patch.powerProfile === 'efficiency' ? 51 : 57;
      }
    }

    if (patch.status && patch.status !== srv.status) {
      srv.status = patch.status;
      if (patch.status !== 'running') {
        srv.hashrate = 0;
        srv.powerWatts = 0;
        srv.temperatureC = 32;
        srv.dailyYieldUsdt = 0;
      } else {
        // Restore nominal rates by algorithm
        const baseHash =
          srv.algorithm === 'SHA-256'
            ? 2400
            : srv.algorithm === 'kHeavyHash'
              ? 210
              : srv.algorithm === 'Scrypt'
                ? 192
                : 480;
        const mult =
          srv.powerProfile === 'overclock' ? 1.12 : srv.powerProfile === 'efficiency' ? 0.86 : 1;
        srv.hashrate = Number((baseHash * mult).toFixed(1));
        srv.powerWatts = Math.round((srv.algorithm === 'SHA-256' ? 41000 : 32000) * mult);
        srv.temperatureC = srv.powerProfile === 'overclock' ? 63 : 56;
        srv.dailyYieldUsdt = Number(((srv.algorithm === 'SHA-256' ? 132 : 88) * mult).toFixed(2));
        srv.lastShareAt = new Date().toISOString();
      }
    }

    this.persist();
    return srv;
  }

  deleteServer(serverId: string): void {
    const idx = this.state.servers.findIndex((s) => s.id === serverId);
    if (idx === -1) throw new Error('Mining server not found.');
    this.state.servers.splice(idx, 1);
    this.persist();
  }

  sweepServerPayout(serverId: string): LedgerTransaction {
    const srv = this.state.servers.find((s) => s.id === serverId);
    if (!srv) throw new Error('Mining server not found.');
    if (srv.unpaidPoolUsdt < 0.01) {
      throw new Error('No unpaid pool balance available to sweep on this server.');
    }
    const wallet = this.state.wallets.find((w) => w.id === srv.assignedWalletId);
    if (!wallet) throw new Error('Assigned TRC20 wallet not found.');

    const amount = Number(srv.unpaidPoolUsdt.toFixed(4));
    srv.unpaidPoolUsdt = 0;
    wallet.miningBalanceUsdt = Number((wallet.miningBalanceUsdt + amount).toFixed(4));
    wallet.totalSettledUsdt = Number((wallet.totalSettledUsdt + amount).toFixed(4));

    const tx: LedgerTransaction = {
      id: `tx_${crypto.randomBytes(5).toString('hex')}`,
      txHash: createTxHash(),
      timestamp: new Date().toISOString(),
      type: 'pool_settlement',
      token: 'USDT-TRC20',
      amount,
      feeTrx: 13.78,
      energyUsed: 31895,
      fromAddress: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7',
      toAddress: wallet.address,
      walletId: wallet.id,
      serverId: srv.id,
      status: 'confirmed',
      note: `Manual pool sweep · ${srv.name}`,
    };

    this.state.transactions.unshift(tx);
    this.persist();
    return tx;
  }

  sweepAllEligible(): LedgerTransaction[] {
    const created: LedgerTransaction[] = [];
    for (const srv of this.state.servers) {
      if (srv.unpaidPoolUsdt >= 1) {
        created.push(this.sweepServerPayout(srv.id));
      }
    }
    return created;
  }

  togglePayoutRule(ruleId: string, enabled?: boolean): PayoutRule {
    const rule = this.state.payoutRules.find((r) => r.id === ruleId);
    if (!rule) throw new Error('Payout rule not found.');
    rule.enabled = enabled !== undefined ? enabled : !rule.enabled;
    this.persist();
    return rule;
  }

  tickMiningTelemetry(): VaultState {
    const nowIso = new Date().toISOString();
    for (const srv of this.state.servers) {
      if (srv.status !== 'running') continue;
      // Realistic incremental share and pool accrual (~5s tick)
      const jitter = 0.985 + Math.random() * 0.03;
      srv.hashrate = Number((srv.hashrate * (0.995 + Math.random() * 0.01)).toFixed(1));
      srv.acceptedShares += Math.floor(8 + Math.random() * 14);
      if (Math.random() < 0.06) srv.rejectedShares += 1;
      srv.uptimeHours = Number((srv.uptimeHours + 0.01).toFixed(2));
      const perTickYield = (srv.dailyYieldUsdt / 17280) * jitter * 4;
      srv.unpaidPoolUsdt = Number((srv.unpaidPoolUsdt + perTickYield).toFixed(4));
      srv.lastShareAt = nowIso;

      // Auto-settle if threshold reached
      if (srv.unpaidPoolUsdt >= srv.autoPayoutThresholdUsdt) {
        this.sweepServerPayout(srv.id);
      }
    }
    this.persist();
    return this.state;
  }
}

export const vaultStore = new VaultStore();
