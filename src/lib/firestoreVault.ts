import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { OnChainAccountSnapshot } from '../../server/tronNetwork';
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
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  base58ToHexAddress,
  deriveTronAddressFromPrivateKey,
  generateTronKeypair,
  hexAddressToBase58,
  isValidTronAddress,
} from './tronCrypto';

export interface UserVaultProfile {
  uid: string;
  email: string;
  displayName: string;
  demoSeeded: boolean;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function createTxHash(): string {
  return randomHex(32);
}

function sanitizeId(raw: string, maxLen = 64): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned || `id_${randomHex(4)}`;
}

function sanitizeLabel(raw: string, fallback: string, maxLen = 80): string {
  const trimmed = raw.trim();
  return (trimmed || fallback).slice(0, maxLen);
}

interface FirestoreWalletDoc {
  id: string;
  ownerId: string;
  label: string;
  address: string;
  hexAddress: string;
  kind: 'generated' | 'watched';
  role: Trc20Wallet['role'];
  encryptedOrLocalPrivKey?: string;
  createdAtIso: string;
  trxBalance: number;
  usdtBalance: number;
  bandwidthRemaining: number;
  bandwidthLimit: number;
  energyRemaining: number;
  energyLimit: number;
  activated: boolean;
  lastSyncedAt?: string | null;
  syncSource: 'trongrid' | 'tronscan' | 'offline';
  miningBalanceUsdt: number;
  totalSettledUsdt: number;
}

function walletFromDoc(d: FirestoreWalletDoc): Trc20Wallet {
  return {
    id: d.id,
    label: d.label,
    address: d.address,
    hexAddress: d.hexAddress,
    kind: d.kind,
    role: d.role,
    ...(d.encryptedOrLocalPrivKey ? { encryptedOrLocalPrivKey: d.encryptedOrLocalPrivKey } : {}),
    createdAt: d.createdAtIso,
    onChain: {
      trxBalance: d.trxBalance,
      usdtBalance: d.usdtBalance,
      bandwidthRemaining: d.bandwidthRemaining,
      bandwidthLimit: d.bandwidthLimit,
      energyRemaining: d.energyRemaining,
      energyLimit: d.energyLimit,
      activated: d.activated,
      lastSyncedAt: d.lastSyncedAt ?? null,
      syncSource: d.syncSource,
    },
    miningBalanceUsdt: d.miningBalanceUsdt,
    totalSettledUsdt: d.totalSettledUsdt,
  };
}

function buildWalletDoc(
  uid: string,
  wallet: Trc20Wallet
): Record<string, unknown> {
  const docData: Record<string, unknown> = {
    id: wallet.id,
    ownerId: uid,
    label: sanitizeLabel(wallet.label, 'TRC20 Wallet', 80),
    address: wallet.address,
    hexAddress: wallet.hexAddress,
    kind: wallet.kind,
    role: wallet.role,
    createdAtIso: wallet.createdAt.slice(0, 40),
    trxBalance: wallet.onChain.trxBalance,
    usdtBalance: wallet.onChain.usdtBalance,
    bandwidthRemaining: wallet.onChain.bandwidthRemaining,
    bandwidthLimit: wallet.onChain.bandwidthLimit,
    energyRemaining: wallet.onChain.energyRemaining,
    energyLimit: wallet.onChain.energyLimit,
    activated: wallet.onChain.activated,
    lastSyncedAt: wallet.onChain.lastSyncedAt ? wallet.onChain.lastSyncedAt.slice(0, 40) : null,
    syncSource: wallet.onChain.syncSource,
    miningBalanceUsdt: wallet.miningBalanceUsdt,
    totalSettledUsdt: wallet.totalSettledUsdt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (wallet.encryptedOrLocalPrivKey) {
    docData.encryptedOrLocalPrivKey = wallet.encryptedOrLocalPrivKey;
  }
  return docData;
}

export async function fetchTronNetworkTelemetry(force = false): Promise<NetworkTelemetry> {
  const url = force ? '/api/network?force=1' : '/api/network';
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch TRON network telemetry (${res.status})`);
  }
  return (await res.json()) as NetworkTelemetry;
}

async function fetchOnChainSnapshot(address: string): Promise<OnChainAccountSnapshot> {
  const res = await fetch('/api/tron/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  const data = (await res.json()) as { snapshot?: OnChainAccountSnapshot; error?: string };
  if (!res.ok || !data.snapshot) {
    throw new Error(data.error || 'Failed to sync address with TRON mainnet.');
  }
  return data.snapshot;
}

export async function ensureUserProfile(user: User): Promise<UserVaultProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (snap.exists()) {
    const data = snap.data() as UserVaultProfile;
    return {
      uid: data.uid,
      email: data.email,
      displayName: data.displayName,
      demoSeeded: Boolean(data.demoSeeded),
    };
  }

  const email = (user.email || 'operator@tronrig.local').slice(0, 256);
  const displayName = sanitizeLabel(
    user.displayName || email.split('@')[0] || 'Vault Operator',
    'Vault Operator',
    120
  );
  try {
    await setDoc(userRef, {
      uid: user.uid,
      email,
      displayName,
      demoSeeded: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }
  return {
    uid: user.uid,
    email,
    displayName,
    demoSeeded: false,
  };
}

export function subscribeToVault(
  uid: string,
  callbacks: {
    onProfile: (profile: UserVaultProfile | null) => void;
    onWallets: (wallets: Trc20Wallet[]) => void;
    onServers: (servers: MiningServerNode[]) => void;
    onPayoutRules: (rules: PayoutRule[]) => void;
    onTransactions: (transactions: LedgerTransaction[]) => void;
    onError: (err: Error) => void;
  }
): Unsubscribe {
  const unsubscribers: Unsubscribe[] = [];

  const profilePath = `users/${uid}`;
  unsubscribers.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as UserVaultProfile;
          callbacks.onProfile({
            uid: d.uid,
            email: d.email,
            displayName: d.displayName,
            demoSeeded: Boolean(d.demoSeeded),
          });
        } else {
          callbacks.onProfile(null);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, profilePath);
        } catch (wrapped) {
          callbacks.onError(wrapped as Error);
        }
      }
    )
  );

  const walletsPath = `users/${uid}/wallets`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'wallets'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const items = snap.docs
          .map((d) => walletFromDoc(d.data() as FirestoreWalletDoc))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        callbacks.onWallets(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, walletsPath);
        } catch (wrapped) {
          callbacks.onError(wrapped as Error);
        }
      }
    )
  );

  const serversPath = `users/${uid}/servers`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'servers'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const items = snap.docs.map((d) => {
          const raw = d.data() as MiningServerNode & { ownerId?: string };
          return {
            id: raw.id,
            name: raw.name,
            region: raw.region,
            ipAddress: raw.ipAddress,
            algorithm: raw.algorithm,
            hardwareModel: raw.hardwareModel,
            status: raw.status,
            powerProfile: raw.powerProfile,
            hashrate: raw.hashrate,
            hashrateUnit: raw.hashrateUnit,
            powerWatts: raw.powerWatts,
            temperatureC: raw.temperatureC,
            acceptedShares: raw.acceptedShares,
            rejectedShares: raw.rejectedShares,
            uptimeHours: raw.uptimeHours,
            dailyYieldUsdt: raw.dailyYieldUsdt,
            unpaidPoolUsdt: raw.unpaidPoolUsdt,
            poolEndpoint: raw.poolEndpoint,
            assignedWalletId: raw.assignedWalletId,
            autoPayoutThresholdUsdt: raw.autoPayoutThresholdUsdt,
            lastShareAt: raw.lastShareAt,
          };
        });
        callbacks.onServers(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, serversPath);
        } catch (wrapped) {
          callbacks.onError(wrapped as Error);
        }
      }
    )
  );

  const rulesPath = `users/${uid}/payoutRules`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'payoutRules'), where('ownerId', '==', uid), limit(25)),
      (snap) => {
        const items = snap.docs.map((d) => {
          const raw = d.data() as PayoutRule;
          return {
            id: raw.id,
            name: raw.name,
            enabled: raw.enabled,
            triggerMode: raw.triggerMode,
            thresholdUsdt: raw.thresholdUsdt,
            minTrxGasReserve: raw.minTrxGasReserve,
            allocations: raw.allocations,
            lastExecutedAt: raw.lastExecutedAt ?? null,
          };
        });
        callbacks.onPayoutRules(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, rulesPath);
        } catch (wrapped) {
          callbacks.onError(wrapped as Error);
        }
      }
    )
  );

  const txPath = `users/${uid}/transactions`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'transactions'), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        const items = snap.docs
          .map((d) => {
            const raw = d.data() as LedgerTransaction;
            return {
              id: raw.id,
              txHash: raw.txHash,
              timestamp: raw.timestamp,
              type: raw.type,
              token: raw.token,
              amount: raw.amount,
              feeTrx: raw.feeTrx,
              energyUsed: raw.energyUsed,
              fromAddress: raw.fromAddress,
              toAddress: raw.toAddress,
              ...(raw.walletId ? { walletId: raw.walletId } : {}),
              ...(raw.serverId ? { serverId: raw.serverId } : {}),
              status: raw.status,
              note: raw.note,
            };
          })
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        callbacks.onTransactions(items);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, txPath);
        } catch (wrapped) {
          callbacks.onError(wrapped as Error);
        }
      }
    )
  );

  return () => {
    for (const unsub of unsubscribers) unsub();
  };
}

export async function seedDemoVault(user: User): Promise<void> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const profileSnap = await getDoc(userRef);
    if (profileSnap.exists() && profileSnap.data().demoSeeded === true) {
      return;
    }

    const now = Date.now();
    const iso = (offsetMinutes: number) => new Date(now - offsetMinutes * 60_000).toISOString();

    const primaryKeys = generateTronKeypair();
    const opsKeys = generateTronKeypair();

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

    const opsWallet: Trc20Wallet = {
      id: 'wal_ops',
      label: 'Power & Colocation Ops',
      address: opsKeys.base58Address,
      hexAddress: opsKeys.hexAddress,
      kind: 'generated',
      role: 'ops_gas',
      encryptedOrLocalPrivKey: opsKeys.privateKeyHex,
      createdAt: iso(14390),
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
        lastShareAt: iso(1),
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
        lastShareAt: iso(1),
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
        lastShareAt: iso(1),
      },
    ];

    const rules: PayoutRule[] = [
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
        allocations: [{ walletId: primaryWallet.id, percentage: 100 }],
        lastExecutedAt: iso(1440),
      },
    ];

    const txs: LedgerTransaction[] = [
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

    // Single atomic batch (<= 10 seeded docs + profile update)
    const batch = writeBatch(db);

    if (!profileSnap.exists()) {
      const email = (user.email || 'operator@tronrig.local').slice(0, 256);
      const displayName = sanitizeLabel(
        user.displayName || email.split('@')[0] || 'Vault Operator',
        'Vault Operator',
        120
      );
      batch.set(userRef, {
        uid,
        email,
        displayName,
        demoSeeded: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(userRef, {
        demoSeeded: true,
        updatedAt: serverTimestamp(),
      });
    }

    for (const w of [primaryWallet, opsWallet]) {
      batch.set(doc(db, 'users', uid, 'wallets', w.id), buildWalletDoc(uid, w));
    }

    for (const srv of servers) {
      batch.set(doc(db, 'users', uid, 'servers', srv.id), {
        ...srv,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const rule of rules) {
      batch.set(doc(db, 'users', uid, 'payoutRules', rule.id), {
        ...rule,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const tx of txs) {
      batch.set(doc(db, 'users', uid, 'transactions', tx.id), {
        ...tx,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function createGeneratedWallet(
  uid: string,
  label: string,
  role: Trc20Wallet['role']
): Promise<Trc20Wallet> {
  const keys = generateTronKeypair();
  const wallet: Trc20Wallet = {
    id: `wal_${randomHex(4)}`,
    label: sanitizeLabel(label, 'TRC20 Server Wallet', 80),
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

  const path = `users/${uid}/wallets/${wallet.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'wallets', wallet.id), buildWalletDoc(uid, wallet));
    return wallet;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createWatchedWallet(
  uid: string,
  existingWallets: Trc20Wallet[],
  existingTxs: LedgerTransaction[],
  label: string,
  address: string,
  role: Trc20Wallet['role']
): Promise<Trc20Wallet> {
  const trimmed = address.trim();
  if (!isValidTronAddress(trimmed)) {
    throw new Error(
      'Invalid TRC20 address. Must be a 34-character Base58Check address starting with T.'
    );
  }
  if (existingWallets.some((w) => w.address === trimmed)) {
    throw new Error(`Address ${trimmed} is already tracked in your vault.`);
  }
  const hex = base58ToHexAddress(trimmed) ?? hexAddressToBase58(trimmed);

  const wallet: Trc20Wallet = {
    id: `wal_${randomHex(4)}`,
    label: sanitizeLabel(label, 'Watched TRC20 Address', 80),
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

  const path = `users/${uid}/wallets/${wallet.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'wallets', wallet.id), buildWalletDoc(uid, wallet));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  try {
    return await syncWalletWithTronGrid(uid, wallet, existingTxs);
  } catch {
    return wallet;
  }
}

export async function importWalletFromPrivateKey(
  uid: string,
  existingWallets: Trc20Wallet[],
  existingTxs: LedgerTransaction[],
  label: string,
  privateKeyHex: string,
  role: Trc20Wallet['role']
): Promise<Trc20Wallet> {
  const keys = deriveTronAddressFromPrivateKey(privateKeyHex);
  if (existingWallets.some((w) => w.address === keys.base58Address)) {
    throw new Error(`Address ${keys.base58Address} is already in your vault.`);
  }

  const wallet: Trc20Wallet = {
    id: `wal_${randomHex(4)}`,
    label: sanitizeLabel(label, 'Imported TRC20 Key', 80),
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

  const path = `users/${uid}/wallets/${wallet.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'wallets', wallet.id), buildWalletDoc(uid, wallet));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  try {
    return await syncWalletWithTronGrid(uid, wallet, existingTxs);
  } catch {
    return wallet;
  }
}

export async function syncWalletWithTronGrid(
  uid: string,
  wallet: Trc20Wallet,
  existingTxs: LedgerTransaction[]
): Promise<Trc20Wallet> {
  const snap = await fetchOnChainSnapshot(wallet.address);
  const path = `users/${uid}/wallets/${wallet.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'wallets', wallet.id), {
      trxBalance: Math.max(0, snap.trxBalance),
      usdtBalance: Math.max(0, snap.usdtBalance),
      bandwidthRemaining: Math.max(0, snap.bandwidthRemaining),
      bandwidthLimit: Math.max(0, snap.bandwidthLimit),
      energyRemaining: Math.max(0, snap.energyRemaining),
      energyLimit: Math.max(0, snap.energyLimit),
      activated: Boolean(snap.activated),
      lastSyncedAt: snap.lastSyncedAt.slice(0, 40),
      syncSource: snap.syncSource,
      updatedAt: serverTimestamp(),
    });

    const existingHashes = new Set(existingTxs.map((t) => t.txHash));
    for (const tx of snap.recentTransfers) {
      if (
        !existingHashes.has(tx.txHash) &&
        /^[0-9a-fA-F]{16,128}$/.test(tx.txHash) &&
        isValidTronAddress(tx.fromAddress) &&
        isValidTronAddress(tx.toAddress)
      ) {
        const txId = sanitizeId(tx.id, 128);
        batch.set(doc(db, 'users', uid, 'transactions', txId), {
          id: txId,
          ownerId: uid,
          txHash: tx.txHash,
          timestamp: tx.timestamp.slice(0, 40),
          type: tx.type,
          token: tx.token,
          amount: Math.max(0, tx.amount),
          feeTrx: Math.max(0, tx.feeTrx),
          energyUsed: Math.max(0, tx.energyUsed),
          fromAddress: tx.fromAddress,
          toAddress: tx.toAddress,
          walletId: wallet.id,
          status: tx.status,
          note: sanitizeLabel(tx.note, 'On-chain USDT-TRC20 transfer', 200),
          createdAt: serverTimestamp(),
        });
        existingHashes.add(tx.txHash);
      }
    }

    await batch.commit();
    return {
      ...wallet,
      onChain: {
        trxBalance: snap.trxBalance,
        usdtBalance: snap.usdtBalance,
        bandwidthRemaining: snap.bandwidthRemaining,
        bandwidthLimit: snap.bandwidthLimit,
        energyRemaining: snap.energyRemaining,
        energyLimit: snap.energyLimit,
        activated: snap.activated,
        lastSyncedAt: snap.lastSyncedAt,
        syncSource: snap.syncSource,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeWallet(
  uid: string,
  wallets: Trc20Wallet[],
  servers: MiningServerNode[],
  walletId: string
): Promise<void> {
  if (wallets.length <= 1) {
    throw new Error('At least one TRC20 wallet must remain in the vault.');
  }
  const remaining = wallets.filter((w) => w.id !== walletId);
  if (remaining.length === wallets.length) {
    throw new Error('Wallet not found.');
  }
  const fallbackId = remaining[0].id;
  const path = `users/${uid}/wallets/${walletId}`;

  try {
    const batch = writeBatch(db);
    for (const srv of servers) {
      if (srv.assignedWalletId === walletId) {
        batch.update(doc(db, 'users', uid, 'servers', srv.id), {
          assignedWalletId: fallbackId,
          updatedAt: serverTimestamp(),
        });
      }
    }
    batch.delete(doc(db, 'users', uid, 'wallets', walletId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordUsdtDeposit(
  uid: string,
  wallet: Trc20Wallet,
  params: {
    amount: number;
    sourceAddress?: string;
    txHash?: string;
    note?: string;
  }
): Promise<LedgerTransaction> {
  const amt = Number(params.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error('Deposit amount must be greater than 0 USDT.');
  }

  const fromAddr = params.sourceAddress?.trim() || 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7';
  if (params.sourceAddress?.trim() && !isValidTronAddress(fromAddr)) {
    throw new Error('Source address must be a valid Base58Check TRC20 address (starts with T).');
  }

  const cleanHash = params.txHash?.trim();
  const txHash = cleanHash && /^[0-9a-fA-F]{16,128}$/.test(cleanHash) ? cleanHash : createTxHash();

  const tx: LedgerTransaction = {
    id: `tx_${randomHex(5)}`,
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
    note: sanitizeLabel(params.note || '', `TRC20 USDT deposit to ${wallet.label}`, 200),
  };

  const path = `users/${uid}/transactions/${tx.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'wallets', wallet.id), {
      miningBalanceUsdt: Number((wallet.miningBalanceUsdt + amt).toFixed(4)),
      totalSettledUsdt: Number((wallet.totalSettledUsdt + amt).toFixed(4)),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid, 'transactions', tx.id), {
      ...tx,
      ownerId: uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return tx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function executeUsdtTransfer(
  uid: string,
  wallets: Trc20Wallet[],
  params: {
    fromWalletId: string;
    toAddress: string;
    amount: number;
    note?: string;
  }
): Promise<LedgerTransaction> {
  const fromWallet = wallets.find((w) => w.id === params.fromWalletId);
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

  const destWallet = wallets.find((w) => w.address === toAddr);
  const tx: LedgerTransaction = {
    id: `tx_${randomHex(5)}`,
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
    note: sanitizeLabel(params.note || '', `TRC20 transfer to ${toAddr.slice(0, 8)}...`, 200),
  };

  const path = `users/${uid}/transactions/${tx.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'wallets', fromWallet.id), {
      miningBalanceUsdt: Number(Math.max(0, fromWallet.miningBalanceUsdt - amt).toFixed(4)),
      updatedAt: serverTimestamp(),
    });
    if (destWallet) {
      batch.update(doc(db, 'users', uid, 'wallets', destWallet.id), {
        miningBalanceUsdt: Number((destWallet.miningBalanceUsdt + amt).toFixed(4)),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'users', uid, 'transactions', tx.id), {
      ...tx,
      ownerId: uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return tx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createMiningServer(
  uid: string,
  wallets: Trc20Wallet[],
  input: {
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
  }
): Promise<MiningServerNode> {
  const wallet = wallets.find((w) => w.id === input.assignedWalletId);
  if (!wallet) throw new Error('Assigned TRC20 wallet does not exist.');

  const node: MiningServerNode = {
    id: `srv_${randomHex(4)}`,
    name: sanitizeLabel(input.name, `Node-${Math.floor(100 + Math.random() * 899)}`, 80),
    region: sanitizeLabel(input.region, 'Global · Edge', 80),
    ipAddress: `10.${Math.floor(20 + Math.random() * 60)}.${Math.floor(1 + Math.random() * 200)}.${Math.floor(10 + Math.random() * 230)}`,
    algorithm: input.algorithm,
    hardwareModel: sanitizeLabel(input.hardwareModel, 'Custom ASIC Cluster', 100),
    status: 'running',
    powerProfile: 'balanced',
    hashrate: Math.max(0, Number(input.hashrate) || 0),
    hashrateUnit: input.hashrateUnit,
    powerWatts: Math.max(0, Number(input.powerWatts) || 0),
    temperatureC: 56,
    acceptedShares: 120,
    rejectedShares: 0,
    uptimeHours: 0.1,
    dailyYieldUsdt: Math.max(0, Number(input.dailyYieldUsdt) || 0),
    unpaidPoolUsdt: 0,
    poolEndpoint: sanitizeLabel(
      input.poolEndpoint,
      'stratum+tcp://pool.tronrig.io:3333',
      160
    ),
    assignedWalletId: wallet.id,
    autoPayoutThresholdUsdt: Math.max(10, Number(input.autoPayoutThresholdUsdt) || 50),
    lastShareAt: new Date().toISOString(),
  };

  const path = `users/${uid}/servers/${node.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'servers', node.id), {
      ...node,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return node;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function patchMiningServer(
  uid: string,
  srv: MiningServerNode,
  wallets: Trc20Wallet[],
  patch: {
    status?: ServerStatus;
    powerProfile?: PowerProfile;
    assignedWalletId?: string;
    autoPayoutThresholdUsdt?: number;
  }
): Promise<void> {
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  let nextProfile = srv.powerProfile;
  let nextHashrate = srv.hashrate;
  let nextWatts = srv.powerWatts;
  let nextTemp = srv.temperatureC;
  let nextYield = srv.dailyYieldUsdt;
  let nextStatus = srv.status;

  if (patch.assignedWalletId) {
    if (!wallets.some((w) => w.id === patch.assignedWalletId)) {
      throw new Error('Assigned wallet not found.');
    }
    updates.assignedWalletId = patch.assignedWalletId;
  }

  if (patch.autoPayoutThresholdUsdt !== undefined) {
    updates.autoPayoutThresholdUsdt = Math.max(5, Number(patch.autoPayoutThresholdUsdt));
  }

  if (patch.powerProfile) {
    const prevMult =
      srv.powerProfile === 'overclock' ? 1.12 : srv.powerProfile === 'efficiency' ? 0.86 : 1;
    const nextMult =
      patch.powerProfile === 'overclock' ? 1.12 : patch.powerProfile === 'efficiency' ? 0.86 : 1;
    const ratio = nextMult / prevMult;
    nextProfile = patch.powerProfile;
    updates.powerProfile = nextProfile;

    if (srv.status === 'running') {
      nextHashrate = Number((srv.hashrate * ratio).toFixed(1));
      nextYield = Number((srv.dailyYieldUsdt * ratio).toFixed(2));
      nextWatts = Math.round(
        (srv.powerWatts *
          (patch.powerProfile === 'overclock'
            ? 1.18
            : patch.powerProfile === 'efficiency'
              ? 0.78
              : 1)) /
          (prevMult === 1.12 ? 1.18 : prevMult === 0.86 ? 0.78 : 1)
      );
      nextTemp =
        patch.powerProfile === 'overclock' ? 64 : patch.powerProfile === 'efficiency' ? 51 : 57;
      updates.hashrate = nextHashrate;
      updates.dailyYieldUsdt = nextYield;
      updates.powerWatts = nextWatts;
      updates.temperatureC = nextTemp;
    }
  }

  if (patch.status && patch.status !== srv.status) {
    nextStatus = patch.status;
    updates.status = nextStatus;
    if (patch.status !== 'running') {
      updates.hashrate = 0;
      updates.powerWatts = 0;
      updates.temperatureC = 32;
      updates.dailyYieldUsdt = 0;
    } else {
      const baseHash =
        srv.algorithm === 'SHA-256'
          ? 2400
          : srv.algorithm === 'kHeavyHash'
            ? 210
            : srv.algorithm === 'Scrypt'
              ? 192
              : 480;
      const mult =
        nextProfile === 'overclock' ? 1.12 : nextProfile === 'efficiency' ? 0.86 : 1;
      updates.hashrate = Number((baseHash * mult).toFixed(1));
      updates.powerWatts = Math.round((srv.algorithm === 'SHA-256' ? 41000 : 32000) * mult);
      updates.temperatureC = nextProfile === 'overclock' ? 63 : 56;
      updates.dailyYieldUsdt = Number(((srv.algorithm === 'SHA-256' ? 132 : 88) * mult).toFixed(2));
      updates.lastShareAt = new Date().toISOString();
    }
  }

  const path = `users/${uid}/servers/${srv.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'servers', srv.id), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMiningServer(uid: string, serverId: string): Promise<void> {
  const path = `users/${uid}/servers/${serverId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'servers', serverId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sweepSingleServer(
  uid: string,
  srv: MiningServerNode,
  wallet: Trc20Wallet
): Promise<LedgerTransaction> {
  if (srv.unpaidPoolUsdt < 0.01) {
    throw new Error('No unpaid pool balance available to sweep on this server.');
  }

  const amount = Number(srv.unpaidPoolUsdt.toFixed(4));
  const tx: LedgerTransaction = {
    id: `tx_${randomHex(5)}`,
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
    note: sanitizeLabel(`Manual pool sweep · ${srv.name}`, 'Manual pool sweep', 200),
  };

  const path = `users/${uid}/servers/${srv.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'servers', srv.id), {
      unpaidPoolUsdt: 0,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid, 'wallets', wallet.id), {
      miningBalanceUsdt: Number((wallet.miningBalanceUsdt + amount).toFixed(4)),
      totalSettledUsdt: Number((wallet.totalSettledUsdt + amount).toFixed(4)),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid, 'transactions', tx.id), {
      ...tx,
      ownerId: uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return tx;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function sweepAllEligibleServers(
  uid: string,
  servers: MiningServerNode[],
  wallets: Trc20Wallet[]
): Promise<LedgerTransaction[]> {
  const eligible = servers.filter((s) => s.unpaidPoolUsdt >= 1);
  if (eligible.length === 0) return [];

  const walletTotals = new Map<string, { mining: number; settled: number }>();
  for (const w of wallets) {
    walletTotals.set(w.id, {
      mining: w.miningBalanceUsdt,
      settled: w.totalSettledUsdt,
    });
  }

  const created: LedgerTransaction[] = [];
  const path = `users/${uid}/servers`;

  try {
    const batch = writeBatch(db);
    for (const srv of eligible) {
      const wallet = wallets.find((w) => w.id === srv.assignedWalletId);
      if (!wallet) continue;
      const amount = Number(srv.unpaidPoolUsdt.toFixed(4));
      const cur = walletTotals.get(wallet.id)!;
      cur.mining = Number((cur.mining + amount).toFixed(4));
      cur.settled = Number((cur.settled + amount).toFixed(4));

      const tx: LedgerTransaction = {
        id: `tx_${randomHex(5)}`,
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
        note: sanitizeLabel(`Batch pool sweep · ${srv.name}`, 'Batch pool sweep', 200),
      };
      created.push(tx);

      batch.update(doc(db, 'users', uid, 'servers', srv.id), {
        unpaidPoolUsdt: 0,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', uid, 'transactions', tx.id), {
        ...tx,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    for (const w of wallets) {
      const totals = walletTotals.get(w.id)!;
      if (totals.mining !== w.miningBalanceUsdt || totals.settled !== w.totalSettledUsdt) {
        batch.update(doc(db, 'users', uid, 'wallets', w.id), {
          miningBalanceUsdt: totals.mining,
          totalSettledUsdt: totals.settled,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleRuleEnabled(
  uid: string,
  ruleId: string,
  enabled: boolean
): Promise<void> {
  const path = `users/${uid}/payoutRules/${ruleId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'payoutRules', ruleId), {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export type { VaultState };
