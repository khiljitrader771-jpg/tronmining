import {
  Activity,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Check,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  LogOut,
  Menu,
  Moon,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFirebaseAuth } from './components/FirebaseProvider';
import { HashrateChart } from './components/HashrateChart';
import { AddServerModal } from './components/ServerModal';
import {
  AddUsdtModal,
  CreateWalletModal,
  TransferModal,
  WalletInspectModal,
} from './components/WalletModals';
import {
  createGeneratedWallet,
  createMiningServer,
  createWatchedWallet,
  ensureUserProfile,
  executeUsdtTransfer,
  fetchTronNetworkTelemetry,
  importWalletFromPrivateKey,
  patchMiningServer,
  recordUsdtDeposit,
  removeMiningServer,
  removeWallet,
  seedDemoVault,
  subscribeToVault,
  sweepAllEligibleServers,
  sweepSingleServer,
  syncWalletWithTronGrid,
  toggleRuleEnabled,
  type UserVaultProfile,
} from './lib/firestoreVault';
import { isValidTronAddress, shortenAddress } from './lib/tronCrypto';
import type {
  LedgerTransaction,
  MiningServerNode,
  NetworkTelemetry,
  PayoutRule,
  PowerProfile,
  Trc20Wallet,
  VaultState,
} from './shared/types';

type NavTab = 'overview' | 'wallets' | 'servers' | 'payouts';

const ROLE_LABELS: Record<Trc20Wallet['role'], string> = {
  primary_payout: 'Primary Payout',
  cold_reserve: 'Cold Reserve',
  ops_gas: 'Operations & Gas',
  custom: 'Custom Pool',
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface TelemetryOffset {
  extraShares: number;
  extraUnpaidUsdt: number;
  extraUptimeHours: number;
  hashrateFactor: number;
}

export default function App() {
  const { user, authReady, signingIn, authError, signInWithGoogle, signOutUser } =
    useFirebaseAuth();

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);

  const [profile, setProfile] = useState<UserVaultProfile | null>(null);
  const [wallets, setWallets] = useState<Trc20Wallet[]>([]);
  const [baseServers, setBaseServers] = useState<MiningServerNode[]>([]);
  const [payoutRules, setPayoutRules] = useState<PayoutRule[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [telemetryOffsets, setTelemetryOffsets] = useState<Record<string, TelemetryOffset>>({});

  const [vaultReady, setVaultReady] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [seedingDemo, setSeedingDemo] = useState(false);

  const [network, setNetwork] = useState<NetworkTelemetry>({
    blockHeight: 68_420_115,
    trxPriceUsd: 0.245,
    usdtPriceUsd: 1,
    energyUnitSun: 420,
    estimatedUsdtTransferEnergy: 32_000,
    estimatedUsdtTransferFeeTrx: 13.78,
    estimatedUsdtTransferFeeTrxUnactivated: 27.64,
    lastUpdated: new Date().toISOString(),
    source: 'fallback',
  });
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Modals & Inspectors
  const [createWalletOpen, setCreateWalletOpen] = useState(false);
  const [addUsdtOpen, setAddUsdtOpen] = useState(false);
  const [addUsdtWalletId, setAddUsdtWalletId] = useState<string | undefined>(undefined);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferSourceId, setTransferSourceId] = useState<string | undefined>(undefined);
  const [inspectWalletId, setInspectWalletId] = useState<string | null>(null);
  const [addServerOpen, setAddServerOpen] = useState(false);

  // Busy indicators
  const [syncingWalletId, setSyncingWalletId] = useState<string | null>(null);
  const [sweepingId, setSweepingId] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Filters
  const [serverFilter, setServerFilter] = useState<'all' | 'running' | 'paused'>('all');
  const [serverQuery, setServerQuery] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState<
    'all' | 'pool_settlement' | 'trc20_transfer' | 'onchain'
  >('all');
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [quickWatchAddress, setQuickWatchAddress] = useState('');

  if (fatalError) {
    throw fatalError;
  }

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Fetch TRON network telemetry on load
  useEffect(() => {
    let mounted = true;
    fetchTronNetworkTelemetry()
      .then((net) => {
        if (mounted) setNetwork(net);
      })
      .catch(() => {
        // Keep fallback telemetry
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Subscribe to Firestore vault only when auth is ready and user is authenticated
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid || !user) {
      setProfile(null);
      setWallets([]);
      setBaseServers([]);
      setPayoutRules([]);
      setTransactions([]);
      setTelemetryOffsets({});
      setVaultReady(false);
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    ensureUserProfile(user)
      .then((ensuredProfile) => {
        if (cancelled) return;
        setProfile(ensuredProfile);

        let walletsLoaded = false;
        let serversLoaded = false;
        let rulesLoaded = false;
        let txsLoaded = false;
        const markReady = () => {
          if (walletsLoaded && serversLoaded && rulesLoaded && txsLoaded) {
            setVaultReady(true);
          }
        };

        unsubscribe = subscribeToVault(uid, {
          onProfile: (p) => setProfile(p),
          onWallets: (items) => {
            setWallets(items);
            walletsLoaded = true;
            markReady();
          },
          onServers: (items) => {
            setBaseServers(items);
            serversLoaded = true;
            markReady();
          },
          onPayoutRules: (items) => {
            setPayoutRules(items);
            rulesLoaded = true;
            markReady();
          },
          onTransactions: (items) => {
            setTransactions(items);
            txsLoaded = true;
            markReady();
          },
          onError: (err) => {
            setFatalError(err);
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setFatalError(err as Error);
        }
      });

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [authReady, uid, user]);

  // Local in-memory mining telemetry simulation (zero Firestore writes on ticks)
  useEffect(() => {
    if (!uid || baseServers.length === 0) return;
    const hasRunning = baseServers.some((s) => s.status === 'running');
    if (!hasRunning) return;

    const timer = setInterval(() => {
      setTelemetryOffsets((prev) => {
        const next: Record<string, TelemetryOffset> = { ...prev };
        for (const srv of baseServers) {
          if (srv.status !== 'running') continue;
          const cur = next[srv.id] ?? {
            extraShares: 0,
            extraUnpaidUsdt: 0,
            extraUptimeHours: 0,
            hashrateFactor: 1,
          };
          const jitter = 0.985 + Math.random() * 0.03;
          const perTickYield = (srv.dailyYieldUsdt / 17280) * jitter * 4;
          next[srv.id] = {
            extraShares: cur.extraShares + Math.floor(8 + Math.random() * 14),
            extraUnpaidUsdt: Number((cur.extraUnpaidUsdt + perTickYield).toFixed(4)),
            extraUptimeHours: Number((cur.extraUptimeHours + 0.01).toFixed(2)),
            hashrateFactor: 0.992 + Math.random() * 0.016,
          };
        }
        return next;
      });
    }, 6000);

    return () => clearInterval(timer);
  }, [uid, baseServers]);

  const servers = useMemo<MiningServerNode[]>(() => {
    return baseServers.map((srv) => {
      const off = telemetryOffsets[srv.id];
      if (!off || srv.status !== 'running') return srv;
      return {
        ...srv,
        hashrate: Number((srv.hashrate * off.hashrateFactor).toFixed(1)),
        acceptedShares: srv.acceptedShares + off.extraShares,
        uptimeHours: Number((srv.uptimeHours + off.extraUptimeHours).toFixed(2)),
        unpaidPoolUsdt: Number((srv.unpaidPoolUsdt + off.extraUnpaidUsdt).toFixed(4)),
      };
    });
  }, [baseServers, telemetryOffsets]);

  const state: VaultState | null = useMemo(() => {
    if (!user || !vaultReady) return null;
    return {
      wallets,
      servers,
      payoutRules,
      transactions,
    };
  }, [user, vaultReady, wallets, servers, payoutRules, transactions]);

  const inspectWallet = useMemo(
    () => wallets.find((w) => w.id === inspectWalletId) ?? null,
    [wallets, inspectWalletId]
  );

  const copyToClipboard = useCallback(
    (text: string, label = 'Copied to clipboard') => {
      navigator.clipboard.writeText(text);
      setCopiedText(text);
      showToast(label);
      setTimeout(() => setCopiedText(null), 1500);
    },
    [showToast]
  );

  // Aggregated metrics
  const metrics = useMemo(() => {
    if (!state) {
      return {
        totalUsdt: 0,
        totalOnChainUsdt: 0,
        totalMiningUsdt: 0,
        totalTrx: 0,
        totalUnpaidPoolUsdt: 0,
        dailyYieldUsdt: 0,
        totalWatts: 0,
        runningCount: 0,
        sha256HashrateTh: 0,
      };
    }
    const totalMiningUsdt = state.wallets.reduce((acc, w) => acc + w.miningBalanceUsdt, 0);
    const totalOnChainUsdt = state.wallets.reduce((acc, w) => acc + w.onChain.usdtBalance, 0);
    const totalTrx = state.wallets.reduce((acc, w) => acc + w.onChain.trxBalance, 0);
    const totalUnpaidPoolUsdt = state.servers.reduce((acc, s) => acc + s.unpaidPoolUsdt, 0);
    const dailyYieldUsdt = state.servers.reduce(
      (acc, s) => acc + (s.status === 'running' ? s.dailyYieldUsdt : 0),
      0
    );
    const totalWatts = state.servers.reduce(
      (acc, s) => acc + (s.status === 'running' ? s.powerWatts : 0),
      0
    );
    const runningCount = state.servers.filter((s) => s.status === 'running').length;
    const sha256HashrateTh = state.servers
      .filter((s) => s.status === 'running' && s.algorithm === 'SHA-256')
      .reduce((acc, s) => acc + s.hashrate, 0);

    return {
      totalUsdt: totalMiningUsdt + totalOnChainUsdt,
      totalOnChainUsdt,
      totalMiningUsdt,
      totalTrx,
      totalUnpaidPoolUsdt,
      dailyYieldUsdt,
      totalWatts,
      runningCount,
      sha256HashrateTh,
    };
  }, [state]);

  const primaryWallet = useMemo(() => {
    if (!state || state.wallets.length === 0) return null;
    return state.wallets.find((w) => w.role === 'primary_payout') || state.wallets[0];
  }, [state]);

  const filteredServers = useMemo(() => {
    if (!state) return [];
    return state.servers.filter((s) => {
      if (serverFilter === 'running' && s.status !== 'running') return false;
      if (serverFilter === 'paused' && s.status === 'running') return false;
      if (serverQuery.trim()) {
        const q = serverQuery.toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.hardwareModel.toLowerCase().includes(q) ||
          s.algorithm.toLowerCase().includes(q) ||
          s.region.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state, serverFilter, serverQuery]);

  const filteredTransactions = useMemo(() => {
    if (!state) return [];
    return state.transactions.filter((tx) => {
      if (ledgerFilter === 'pool_settlement' && tx.type !== 'pool_settlement') return false;
      if (ledgerFilter === 'trc20_transfer' && tx.type !== 'trc20_transfer') return false;
      if (
        ledgerFilter === 'onchain' &&
        tx.type !== 'onchain_inflow' &&
        tx.type !== 'onchain_outflow'
      ) {
        return false;
      }
      if (ledgerQuery.trim()) {
        const q = ledgerQuery.toLowerCase();
        return (
          tx.txHash.toLowerCase().includes(q) ||
          tx.fromAddress.toLowerCase().includes(q) ||
          tx.toAddress.toLowerCase().includes(q) ||
          tx.note.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state, ledgerFilter, ledgerQuery]);

  // Handlers
  async function handleSeedDemo() {
    if (!user) return;
    setSeedingDemo(true);
    try {
      await seedDemoVault(user);
      showToast('Sample mining fleet & TRC20 vault initialized');
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setSeedingDemo(false);
    }
  }

  async function handleSyncWallet(walletId: string) {
    if (!uid) return;
    const wallet = wallets.find((w) => w.id === walletId);
    if (!wallet) return;
    setSyncingWalletId(walletId);
    try {
      const updated = await syncWalletWithTronGrid(uid, wallet, transactions);
      showToast(
        `Synced ${updated.label} (${updated.onChain.syncSource.toUpperCase()})`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSyncingWalletId(null);
    }
  }

  async function handleQuickWatch(e: React.FormEvent) {
    e.preventDefault();
    if (!uid) return;
    const addr = quickWatchAddress.trim();
    if (!isValidTronAddress(addr)) {
      showToast('Invalid TRC20 address. Must be 34 chars starting with T.');
      return;
    }
    try {
      await createWatchedWallet(
        uid,
        wallets,
        transactions,
        `Watched ${shortenAddress(addr, 5, 4)}`,
        addr,
        'custom'
      );
      setQuickWatchAddress('');
      showToast(`Tracking ${shortenAddress(addr)} on TRON mainnet`);
    } catch (err) {
      showToast((err as Error).message);
    }
  }

  async function handleSweepServer(serverId: string) {
    if (!uid) return;
    const srv = servers.find((s) => s.id === serverId);
    if (!srv) return;
    const wallet = wallets.find((w) => w.id === srv.assignedWalletId);
    if (!wallet) {
      showToast('Assigned TRC20 wallet not found.');
      return;
    }
    setSweepingId(serverId);
    try {
      const tx = await sweepSingleServer(uid, srv, wallet);
      setTelemetryOffsets((prev) => {
        const next = { ...prev };
        if (next[serverId]) {
          next[serverId] = { ...next[serverId], extraUnpaidUsdt: 0 };
        }
        return next;
      });
      showToast(`Settled ${tx.amount.toFixed(2)} USDT-TRC20 to wallet`);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSweepingId(null);
    }
  }

  async function handleSweepAll() {
    if (!uid) return;
    setSweepingId('all');
    try {
      const created = await sweepAllEligibleServers(uid, servers, wallets);
      if (created.length === 0) {
        showToast('No servers had >= 1.00 USDT ready to sweep.');
      } else {
        setTelemetryOffsets((prev) => {
          const next = { ...prev };
          for (const tx of created) {
            if (tx.serverId && next[tx.serverId]) {
              next[tx.serverId] = { ...next[tx.serverId], extraUnpaidUsdt: 0 };
            }
          }
          return next;
        });
        const sum = created.reduce((acc, t) => acc + t.amount, 0);
        showToast(
          `Swept ${sum.toFixed(2)} USDT-TRC20 across ${created.length} servers`
        );
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSweepingId(null);
    }
  }

  async function handleToggleServerStatus(srv: MiningServerNode) {
    if (!uid) return;
    const nextStatus = srv.status === 'running' ? 'paused' : 'running';
    try {
      await patchMiningServer(uid, srv, wallets, { status: nextStatus });
      showToast(`${srv.name} ${nextStatus === 'running' ? 'started' : 'paused'}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  }

  async function handleExportCsv() {
    if (!filteredTransactions.length) return;
    const headers = [
      'Timestamp',
      'Type',
      'Token',
      'Amount',
      'FeeTRX',
      'From',
      'To',
      'TxHash',
      'Status',
      'Note',
    ];
    const rows = filteredTransactions.map((t) => [
      t.timestamp,
      t.type,
      t.token,
      t.amount.toFixed(4),
      t.feeTrx.toFixed(2),
      t.fromAddress,
      t.toAddress,
      t.txHash,
      t.status,
      `"${t.note.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tronrig-trc20-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported ledger CSV');
  }

  const navItems: { id: NavTab; label: string; icon: typeof Activity }[] = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'wallets', label: 'TRC20 Wallets', icon: Wallet },
    { id: 'servers', label: 'Mining Servers', icon: Server },
    { id: 'payouts', label: 'Payouts & Ledger', icon: ArrowRightLeft },
  ];

  const pageTitles: Record<NavTab, string> = {
    overview: 'Overview',
    wallets: 'TRC20 Wallets',
    servers: 'Mining Servers',
    payouts: 'Payouts & Ledger',
  };

  // Auth loading state
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B111E] text-slate-900 dark:text-slate-100">
        <div className="flex items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin text-red-500" />
          <span>Connecting to TronRig Vault...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated Sign-In Gate
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B111E] text-slate-900 dark:text-slate-100 p-6">
        <div className="w-full max-w-md bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-2xl space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono text-red-600 dark:text-red-400">
              <Cpu className="w-4 h-4" />
              <span>TRON MAINNET · TRC20 CONSOLE</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              TronRig Vault
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Sign in with Google to access your encrypted TRC20 payout wallets, mining server
              fleet, and real-time settlement ledger synced to Cloud Firestore.
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span>TRON Block Height</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                #{network.blockHeight.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span>TRX / USD</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                ${network.trxPriceUsd.toFixed(4)}
              </span>
            </div>
          </div>

          {authError && (
            <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3.5 py-2.5">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={signingIn}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 text-sm font-medium rounded-xl bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span>Per-operator isolated vault</span>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span>{isDark ? 'Dark' : 'Light'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isVaultEmpty = vaultReady && wallets.length === 0 && servers.length === 0;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B111E] text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[256px] shrink-0 bg-white dark:bg-[#0E1525] border-r border-slate-200 dark:border-slate-800/90 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/90">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            TronRig Vault
          </a>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-red-600/10 text-red-600 dark:text-red-400'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Network Summary, Operator Account & Theme Control */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800/90 space-y-3">
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span>TRON Mainnet Block</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                #{network.blockHeight.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span>TRX / USD</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                ${network.trxPriceUsd.toFixed(4)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span>TRC20 Transfer Est.</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                {network.estimatedUsdtTransferFeeTrx} TRX
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {profile?.displayName || user.displayName || 'Vault Operator'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={signOutUser}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-500 hover:border-red-500/40 transition-colors shrink-0 cursor-pointer"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <span>{isDark ? 'Dark Workspace' : 'Light Workspace'}</span>
            {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800/90 bg-white/80 dark:bg-[#0E1525]/80 backdrop-blur-sm flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 dark:text-slate-400">TRC20 Console</span>
              <span className="text-slate-400 dark:text-slate-600">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-white truncate">
                {pageTitles[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleSweepAll}
              disabled={sweepingId === 'all' || metrics.totalUnpaidPoolUsdt < 1}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>{sweepingId === 'all' ? 'Sweeping...' : 'Sweep Pool Payouts'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'servers') {
                  if (wallets.length === 0) {
                    showToast('Create a TRC20 wallet before provisioning a mining server.');
                    setCreateWalletOpen(true);
                  } else {
                    setAddServerOpen(true);
                  }
                } else {
                  setCreateWalletOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{activeTab === 'servers' ? 'Add Mining Server' : 'New TRC20 Wallet'}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto space-y-6">
          {errorBanner && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-400 flex items-center justify-between">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="underline ml-4 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {!vaultReady || !state ? (
            <div className="space-y-6 animate-pulse">
              <div className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800/60" />
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 h-72 rounded-xl bg-slate-200 dark:bg-slate-800/60" />
                <div className="lg:col-span-4 h-72 rounded-xl bg-slate-200 dark:bg-slate-800/60" />
              </div>
            </div>
          ) : isVaultEmpty ? (
            <section className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-8 sm:p-10 text-center max-w-2xl mx-auto space-y-5">
              <div className="w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto">
                <Wallet className="w-6 h-6 text-red-500" />
              </div>
              <div className="space-y-2">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Initialize Your Cloud TRC20 Vault
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your Firestore vault is active and empty. Load a sample mining fleet with
                  generated TRC20 payout wallets to explore immediately, or create your first
                  wallet from scratch.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                {!profile?.demoSeeded && (
                  <button
                    type="button"
                    onClick={handleSeedDemo}
                    disabled={seedingDemo}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{seedingDemo ? 'Initializing Vault...' : 'Load Sample Fleet & Vault'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCreateWalletOpen(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create First TRC20 Wallet</span>
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* OVERVIEW TAB */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Unified 4-Column KPI Strip */}
                  <section className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                    <div className="p-5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Total USDT-TRC20 Vault
                      </div>
                      <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                        {metrics.totalUsdt.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        <span className="text-xs font-normal text-slate-500">USDT</span>
                      </div>
                      <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {state.wallets.length} wallets · {metrics.totalTrx.toFixed(2)} TRX gas
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Unpaid Pool Balance
                      </div>
                      <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                        {metrics.totalUnpaidPoolUsdt.toFixed(2)}{' '}
                        <span className="text-xs font-normal text-slate-500">USDT</span>
                      </div>
                      <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        Ready for TRC20 settlement
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Projected 24h Yield
                      </div>
                      <div className="mt-1.5 text-2xl font-semibold font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{metrics.dailyYieldUsdt.toFixed(2)}{' '}
                        <span className="text-xs font-normal text-slate-500">USDT/d</span>
                      </div>
                      <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {(metrics.totalWatts / 1000).toFixed(1)} kW active draw
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Active Mining Fleet
                      </div>
                      <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                        {metrics.runningCount} / {state.servers.length}{' '}
                        <span className="text-xs font-normal text-slate-500">Nodes</span>
                      </div>
                      <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {metrics.sha256HashrateTh.toLocaleString()} TH/s SHA-256
                      </div>
                    </div>
                  </section>

                  {/* Main Analytical Split */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                    <div className="lg:col-span-8">
                      <HashrateChart
                        currentDailyYieldUsdt={metrics.dailyYieldUsdt}
                        runningCount={metrics.runningCount}
                      />
                    </div>

                    {/* Primary TRC20 Wallet Summary Panel */}
                    {primaryWallet && (
                      <div className="lg:col-span-4 bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                Primary TRC20 Receiver
                              </div>
                              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                                {primaryWallet.label}
                              </h2>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSyncWallet(primaryWallet.id)}
                              disabled={syncingWalletId === primaryWallet.id}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors cursor-pointer"
                              title="Sync live TRON mainnet balance"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  syncingWalletId === primaryWallet.id ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <span className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                              {primaryWallet.address}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                copyToClipboard(primaryWallet.address, 'TRC20 address copied')
                              }
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                              aria-label="Copy address"
                            >
                              {copiedText === primaryWallet.address ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-4 pt-1 text-xs">
                            <div>
                              <div className="text-slate-500 dark:text-slate-400">
                                Settled Vault USDT
                              </div>
                              <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white tabular-nums">
                                {primaryWallet.miningBalanceUsdt.toFixed(2)}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-500 dark:text-slate-400">
                                On-Chain USDT / TRX
                              </div>
                              <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white tabular-nums">
                                {primaryWallet.onChain.usdtBalance.toFixed(2)} /{' '}
                                {primaryWallet.onChain.trxBalance.toFixed(1)}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAddUsdtWalletId(primaryWallet.id);
                              setAddUsdtOpen(true);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add USDT</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTransferSourceId(primaryWallet.id);
                              setTransferOpen(true);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Send</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectWalletId(primaryWallet.id)}
                            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>QR</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Mining Servers Compact Table */}
                  <section className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Mining Server Fleet
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Real-time worker hashrate and unpaid TRC20 pool balances
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('servers')}
                        className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Manage all servers
                      </button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-5">Server Node</th>
                            <th className="py-3 px-4">Algorithm</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4 text-right">Hashrate</th>
                            <th className="py-3 px-4 text-right">Daily Yield</th>
                            <th className="py-3 px-4 text-right">Unpaid Pool</th>
                            <th className="py-3 px-5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                          {state.servers.map((srv) => (
                            <tr
                              key={srv.id}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                            >
                              <td className="py-3 px-5">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {srv.name}
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                  {srv.hardwareModel} · {srv.region}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                                {srv.algorithm}
                              </td>
                              <td className="py-3 px-4">
                                <span
                                  className={`font-medium ${
                                    srv.status === 'running'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {srv.status === 'running' ? 'Active' : 'Paused'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {srv.hashrate.toLocaleString()} {srv.hashrateUnit}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {srv.dailyYieldUsdt.toFixed(2)} USDT
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                                {srv.unpaidPoolUsdt.toFixed(2)} USDT
                              </td>
                              <td className="py-3 px-5 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSweepServer(srv.id)}
                                    disabled={srv.unpaidPoolUsdt < 0.5 || sweepingId === srv.id}
                                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
                                  >
                                    Sweep
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleServerStatus(srv)}
                                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                    aria-label={
                                      srv.status === 'running' ? 'Pause server' : 'Start server'
                                    }
                                  >
                                    {srv.status === 'running' ? (
                                      <Pause className="w-3.5 h-3.5" />
                                    ) : (
                                      <Play className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Recent Settlements */}
                  <section className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Recent TRC20 Settlements
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('payouts')}
                        className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Full ledger
                      </button>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
                      {state.transactions.slice(0, 5).map((tx) => (
                        <div
                          key={tx.id}
                          className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {tx.type === 'trc20_transfer' || tx.type === 'onchain_outflow' ? (
                              <ArrowUpRight className="w-4 h-4 text-red-500 shrink-0" />
                            ) : (
                              <ArrowDownLeft className="w-4 h-4 text-emerald-500 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {tx.note}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">
                                {shortenAddress(tx.fromAddress, 6, 4)} →{' '}
                                {shortenAddress(tx.toAddress, 6, 4)} · {formatDateTime(tx.timestamp)}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                              {tx.type === 'trc20_transfer' || tx.type === 'onchain_outflow'
                                ? '-'
                                : '+'}
                              {tx.amount.toFixed(2)} {tx.token}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                              {tx.feeTrx > 0 ? `${tx.feeTrx} TRX fee` : 'Energy covered'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {/* WALLETS TAB */}
              {activeTab === 'wallets' && (
                <div className="space-y-6">
                  {/* Quick Address Checksum Validator & Watch Bar */}
                  <form
                    onSubmit={handleQuickWatch}
                    className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
                  >
                    <div className="flex-1 relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={quickWatchAddress}
                        onChange={(e) => setQuickWatchAddress(e.target.value)}
                        placeholder="Paste any TRON mainnet T-address to validate Base58Check & sync on-chain USDT-TRC20..."
                        className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="submit"
                        className="px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Validate & Track
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddUsdtWalletId(primaryWallet?.id);
                          setAddUsdtOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add TRC20 USDT</span>
                      </button>
                    </div>
                  </form>

                  {/* Wallets List */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {state.wallets.map((w) => {
                      const assignedCount = state.servers.filter(
                        (s) => s.assignedWalletId === w.id
                      ).length;
                      return (
                        <article
                          key={w.id}
                          className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5"
                        >
                          <div className="space-y-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {ROLE_LABELS[w.role]} ·{' '}
                                  {w.kind === 'generated' ? 'Self-Custody Key' : 'Watch-Only'} ·{' '}
                                  {assignedCount} {assignedCount === 1 ? 'server' : 'servers'}
                                </div>
                                <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">
                                  {w.label}
                                </h3>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSyncWallet(w.id)}
                                  disabled={syncingWalletId === w.id}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                  title="Sync on-chain balances from TronGrid"
                                >
                                  <RefreshCw
                                    className={`w-3.5 h-3.5 ${
                                      syncingWalletId === w.id ? 'animate-spin' : ''
                                    }`}
                                  />
                                  <span>Sync</span>
                                </button>
                                {state.wallets.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (!uid) return;
                                      try {
                                        await removeWallet(uid, wallets, baseServers, w.id);
                                        showToast(`Removed ${w.label}`);
                                      } catch (err) {
                                        showToast((err as Error).message);
                                      }
                                    }}
                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-500 hover:border-red-500/40 transition-colors cursor-pointer"
                                    aria-label={`Remove ${w.label}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                              <span className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                                {w.address}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(w.address, 'TRC20 address copied')}
                                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                                aria-label="Copy address"
                              >
                                {copiedText === w.address ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-4 pt-1">
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Mining Vault
                                </div>
                                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                                  {w.miningBalanceUsdt.toFixed(2)} USDT
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  On-Chain TRC20
                                </div>
                                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                                  {w.onChain.usdtBalance.toFixed(2)} USDT
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  On-Chain TRX
                                </div>
                                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                                  {w.onChain.trxBalance.toFixed(2)} TRX
                                </div>
                              </div>
                            </div>

                            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                              <span>
                                Bandwidth:{' '}
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  {w.onChain.bandwidthRemaining}/{w.onChain.bandwidthLimit}
                                </span>{' '}
                                · Energy:{' '}
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  {w.onChain.energyRemaining.toLocaleString()}
                                </span>
                              </span>
                              <span>
                                {w.onChain.lastSyncedAt
                                  ? `Synced ${formatDateTime(w.onChain.lastSyncedAt)}`
                                  : 'Not synced yet'}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setAddUsdtWalletId(w.id);
                                  setAddUsdtOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add USDT</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTransferSourceId(w.id);
                                  setTransferOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Send USDT</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setInspectWalletId(w.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>QR & Keys</span>
                              </button>
                            </div>
                            <a
                              href={`https://tronscan.org/#/address/${w.address}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-500 transition-colors"
                            >
                              <span>TronScan</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MINING SERVERS TAB */}
              {activeTab === 'servers' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 self-start">
                      {[
                        { id: 'all', label: `All (${state.servers.length})` },
                        { id: 'running', label: `Running (${metrics.runningCount})` },
                        {
                          id: 'paused',
                          label: `Paused (${state.servers.length - metrics.runningCount})`,
                        },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setServerFilter(tab.id as typeof serverFilter)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            serverFilter === tab.id
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative w-full sm:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={serverQuery}
                        onChange={(e) => setServerQuery(e.target.value)}
                        placeholder="Filter by node, hardware, region..."
                        className="w-full pl-9 pr-3.5 py-2 text-xs rounded-lg bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                      />
                    </div>
                  </div>

                  {filteredServers.length === 0 ? (
                    <div className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                      <HardDrive className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        No mining servers match your filter
                      </div>
                      <button
                        type="button"
                        onClick={() => setAddServerOpen(true)}
                        className="px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors cursor-pointer"
                      >
                        Provision Mining Server
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {filteredServers.map((srv) => {
                        const pctToThreshold = Math.min(
                          100,
                          Math.round((srv.unpaidPoolUsdt / srv.autoPayoutThresholdUsdt) * 100)
                        );
                        return (
                          <article
                            key={srv.id}
                            className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                          >
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                              <div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                  <span
                                    className={`font-semibold ${
                                      srv.status === 'running'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {srv.status === 'running' ? 'Running' : 'Paused'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{srv.algorithm}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{srv.region}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono">{srv.ipAddress}</span>
                                </div>
                                <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-1">
                                  {srv.name}{' '}
                                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                                    ({srv.hardwareModel})
                                  </span>
                                </h3>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={srv.powerProfile}
                                  onChange={async (e) => {
                                    if (!uid) return;
                                    try {
                                      await patchMiningServer(uid, srv, wallets, {
                                        powerProfile: e.target.value as PowerProfile,
                                      });
                                      showToast(`Updated ${srv.name} profile`);
                                    } catch (err) {
                                      showToast((err as Error).message);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  aria-label="Power profile"
                                >
                                  <option value="efficiency">Efficiency Mode</option>
                                  <option value="balanced">Balanced Mode</option>
                                  <option value="overclock">Overclock Mode</option>
                                </select>

                                <button
                                  type="button"
                                  onClick={() => handleSweepServer(srv.id)}
                                  disabled={srv.unpaidPoolUsdt < 0.1 || sweepingId === srv.id}
                                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
                                >
                                  Sweep {srv.unpaidPoolUsdt.toFixed(2)} USDT
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleToggleServerStatus(srv)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                                    srv.status === 'running'
                                      ? 'bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-700'
                                      : 'bg-emerald-600 text-white hover:bg-emerald-500'
                                  }`}
                                >
                                  {srv.status === 'running' ? (
                                    <>
                                      <Pause className="w-3.5 h-3.5" />
                                      <span>Pause</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3.5 h-3.5" />
                                      <span>Start</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!uid) return;
                                    try {
                                      await removeMiningServer(uid, srv.id);
                                      showToast(`Decommissioned ${srv.name}`);
                                    } catch (err) {
                                      showToast((err as Error).message);
                                    }
                                  }}
                                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-500 transition-colors cursor-pointer"
                                  aria-label={`Remove ${srv.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                              <div>
                                <div className="text-slate-500 dark:text-slate-400">Hashrate</div>
                                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                  {srv.hashrate.toLocaleString()} {srv.hashrateUnit}
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500 dark:text-slate-400">Power / Temp</div>
                                <div className="mt-1 font-mono text-slate-900 dark:text-slate-200 tabular-nums">
                                  {(srv.powerWatts / 1000).toFixed(1)} kW · {srv.temperatureC}°C
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500 dark:text-slate-400">
                                  Accepted Shares
                                </div>
                                <div className="mt-1 font-mono text-slate-900 dark:text-slate-200 tabular-nums">
                                  {srv.acceptedShares.toLocaleString()} (
                                  {(
                                    (srv.acceptedShares /
                                      Math.max(1, srv.acceptedShares + srv.rejectedShares)) *
                                    100
                                  ).toFixed(2)}
                                  %)
                                </div>
                              </div>
                              <div>
                                <div className="text-slate-500 dark:text-slate-400">
                                  Payout Wallet
                                </div>
                                <select
                                  value={srv.assignedWalletId}
                                  onChange={async (e) => {
                                    if (!uid) return;
                                    try {
                                      await patchMiningServer(uid, srv, wallets, {
                                        assignedWalletId: e.target.value,
                                      });
                                      showToast(`Routed ${srv.name} payouts to updated wallet`);
                                    } catch (err) {
                                      showToast((err as Error).message);
                                    }
                                  }}
                                  className="mt-1 w-full text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 border-b border-slate-300 dark:border-slate-700 pb-0.5 focus:outline-none cursor-pointer"
                                >
                                  {state.wallets.map((w) => (
                                    <option
                                      key={w.id}
                                      value={w.id}
                                      className="bg-white dark:bg-slate-900"
                                    >
                                      {w.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                                  <span>Auto-Sweep</span>
                                  <span className="font-mono">
                                    {srv.unpaidPoolUsdt.toFixed(1)}/{srv.autoPayoutThresholdUsdt}
                                  </span>
                                </div>
                                <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full bg-red-600 transition-all"
                                    style={{ width: `${pctToThreshold}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* PAYOUTS & LEDGER TAB */}
              {activeTab === 'payouts' && (
                <div className="space-y-6">
                  {/* Automated Payout Routing Rules */}
                  <section className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Automated TRC20 Payout Rules
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Threshold routing and TRX gas reserve protection
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <ShieldCheck className="w-4 h-4 text-emerald-500" />
                        <span>Auto-settlement active</span>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {state.payoutRules.map((rule) => (
                        <div
                          key={rule.id}
                          className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="text-sm font-medium text-slate-900 dark:text-white">
                              {rule.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              Trigger:{' '}
                              {rule.triggerMode === 'threshold'
                                ? `>= ${rule.thresholdUsdt} USDT`
                                : 'Daily 00:00 UTC'}{' '}
                              · Min TRX Reserve: {rule.minTrxGasReserve} TRX ·{' '}
                              {rule.allocations
                                .map((a) => {
                                  const w = state.wallets.find((wal) => wal.id === a.walletId);
                                  return `${a.percentage}% → ${w?.label ?? a.walletId}`;
                                })
                                .join(' + ')}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={async () => {
                              if (!uid) return;
                              try {
                                const nextEnabled = !rule.enabled;
                                await toggleRuleEnabled(uid, rule.id, nextEnabled);
                                showToast(
                                  `${rule.name} ${nextEnabled ? 'enabled' : 'disabled'}`
                                );
                              } catch (err) {
                                showToast((err as Error).message);
                              }
                            }}
                            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              rule.enabled
                                ? 'bg-emerald-600/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {rule.enabled ? 'Rule Enabled' : 'Rule Paused'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Full Ledger Table */}
                  <section className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 self-start">
                        {[
                          { id: 'all', label: 'All Entries' },
                          { id: 'pool_settlement', label: 'Pool Settlements' },
                          { id: 'trc20_transfer', label: 'TRC20 Transfers' },
                          { id: 'onchain', label: 'On-Chain Synced' },
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setLedgerFilter(tab.id as typeof ledgerFilter)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                              ledgerFilter === tab.id
                                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="relative flex-1 sm:w-64">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={ledgerQuery}
                            onChange={(e) => setLedgerQuery(e.target.value)}
                            placeholder="Search hash, address, memo..."
                            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleExportCsv}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-5">Timestamp</th>
                            <th className="py-3 px-4">Type & Memo</th>
                            <th className="py-3 px-4">Route (TRC20)</th>
                            <th className="py-3 px-4 text-right">Amount</th>
                            <th className="py-3 px-4 text-right">Gas / Energy</th>
                            <th className="py-3 px-5 text-right">Tx Hash</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                          {filteredTransactions.map((tx: LedgerTransaction) => (
                            <tr
                              key={tx.id}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                            >
                              <td className="py-3 px-5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {formatDateTime(tx.timestamp)}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {tx.note}
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                  {tx.type.replace('_', ' ')} · {tx.status}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {shortenAddress(tx.fromAddress, 5, 4)} →{' '}
                                {shortenAddress(tx.toAddress, 5, 4)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                                {tx.type === 'trc20_transfer' || tx.type === 'onchain_outflow'
                                  ? '-'
                                  : '+'}
                                {tx.amount.toFixed(2)} {tx.token}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {tx.feeTrx > 0
                                  ? `${tx.feeTrx.toFixed(2)} TRX`
                                  : `${tx.energyUsed.toLocaleString()} E`}
                              </td>
                              <td className="py-3 px-5 text-right font-mono whitespace-nowrap">
                                <a
                                  href={`https://tronscan.org/#/transaction/${tx.txHash}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-slate-500 hover:text-red-500 transition-colors"
                                >
                                  <span>{tx.txHash.slice(0, 10)}...</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      <CreateWalletModal
        open={createWalletOpen}
        onClose={() => setCreateWalletOpen(false)}
        onGenerate={async (label, role) => {
          if (!uid) return;
          const wallet = await createGeneratedWallet(uid, label, role);
          showToast(`Created TRC20 wallet ${shortenAddress(wallet.address)}`);
        }}
        onWatch={async (label, address, role) => {
          if (!uid) return;
          const wallet = await createWatchedWallet(
            uid,
            wallets,
            transactions,
            label,
            address,
            role
          );
          showToast(`Tracking ${shortenAddress(wallet.address)}`);
        }}
        onImportKey={async (label, privateKeyHex, role) => {
          if (!uid) return;
          const wallet = await importWalletFromPrivateKey(
            uid,
            wallets,
            transactions,
            label,
            privateKeyHex,
            role
          );
          showToast(`Imported ${shortenAddress(wallet.address)}`);
        }}
      />

      {state && (
        <AddUsdtModal
          open={addUsdtOpen}
          wallets={state.wallets}
          initialWalletId={addUsdtWalletId}
          onClose={() => setAddUsdtOpen(false)}
          onDeposit={async (payload) => {
            if (!uid) return;
            const target = wallets.find((w) => w.id === payload.walletId);
            if (!target) throw new Error('Destination wallet not found.');
            const tx = await recordUsdtDeposit(uid, target, payload);
            showToast(`Added ${tx.amount.toFixed(2)} USDT-TRC20`);
          }}
          onSyncChain={handleSyncWallet}
        />
      )}

      {state && (
        <TransferModal
          open={transferOpen}
          wallets={state.wallets}
          initialFromWalletId={transferSourceId}
          network={network}
          onClose={() => setTransferOpen(false)}
          onTransfer={async (payload) => {
            if (!uid) return;
            const tx = await executeUsdtTransfer(uid, wallets, payload);
            showToast(`Dispatched ${tx.amount.toFixed(2)} USDT-TRC20`);
          }}
        />
      )}

      <WalletInspectModal wallet={inspectWallet} onClose={() => setInspectWalletId(null)} />

      {state && (
        <AddServerModal
          open={addServerOpen}
          wallets={state.wallets}
          onClose={() => setAddServerOpen(false)}
          onCreate={async (payload) => {
            if (!uid) return;
            const srv = await createMiningServer(uid, wallets, payload);
            showToast(`Provisioned ${srv.name}`);
          }}
        />
      )}

      {/* Non-blocking Feedback Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium shadow-lg border border-slate-700 flex items-center gap-2"
        >
          <Cpu className="w-3.5 h-3.5 text-red-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
