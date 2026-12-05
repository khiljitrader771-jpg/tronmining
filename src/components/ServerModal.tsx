import { X } from 'lucide-react';
import { useState } from 'react';
import { shortenAddress } from '../lib/tronCrypto';
import type { MiningServerNode, RigAlgorithm, Trc20Wallet } from '../shared/types';

interface AddServerModalProps {
  open: boolean;
  wallets: Trc20Wallet[];
  onClose: () => void;
  onCreate: (payload: {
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
  }) => Promise<void>;
}

const ALGO_PRESETS: Record<
  RigAlgorithm,
  { unit: MiningServerNode['hashrateUnit']; hashrate: number; watts: number; yield: number; model: string }
> = {
  'SHA-256': { unit: 'TH/s', hashrate: 2150, watts: 35500, yield: 118.4, model: 'Antminer S21 Pro (10x)' },
  kHeavyHash: { unit: 'TH/s', hashrate: 180, watts: 28000, yield: 84.2, model: 'IceRiver KS5L (12x)' },
  Scrypt: { unit: 'GH/s', hashrate: 192, watts: 38400, yield: 102.6, model: 'Antminer L9 (12x)' },
  EtHash: { unit: 'GH/s', hashrate: 54, watts: 19200, yield: 64.5, model: 'Jasminer X16-Q (28x)' },
  RandomX: { unit: 'kH/s', hashrate: 1420, watts: 14800, yield: 42.0, model: 'EPYC 9654 Compute Blade (8x)' },
};

export function AddServerModal({ open, wallets, onClose, onCreate }: AddServerModalProps) {
  const [name, setName] = useState('');
  const [region, setRegion] = useState('Frankfurt · EU-Central');
  const [algorithm, setAlgorithm] = useState<RigAlgorithm>('SHA-256');
  const [hardwareModel, setHardwareModel] = useState(ALGO_PRESETS['SHA-256'].model);
  const [hashrate, setHashrate] = useState(String(ALGO_PRESETS['SHA-256'].hashrate));
  const [hashrateUnit, setHashrateUnit] = useState<MiningServerNode['hashrateUnit']>('TH/s');
  const [powerWatts, setPowerWatts] = useState(String(ALGO_PRESETS['SHA-256'].watts));
  const [dailyYieldUsdt, setDailyYieldUsdt] = useState(String(ALGO_PRESETS['SHA-256'].yield));
  const [poolEndpoint, setPoolEndpoint] = useState('stratum+tcp://sha256.eu-pool.tronrig.io:3333');
  const [assignedWalletId, setAssignedWalletId] = useState(wallets[0]?.id || '');
  const [threshold, setThreshold] = useState('100');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function handleAlgorithmChange(algo: RigAlgorithm) {
    const preset = ALGO_PRESETS[algo];
    setAlgorithm(algo);
    setHardwareModel(preset.model);
    setHashrate(String(preset.hashrate));
    setHashrateUnit(preset.unit);
    setPowerWatts(String(preset.watts));
    setDailyYieldUsdt(String(preset.yield));
    setPoolEndpoint(`stratum+tcp://${algo.toLowerCase()}.pool.tronrig.io:3333`);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim() || `Node-${Math.floor(100 + Math.random() * 899)}`,
        region,
        algorithm,
        hardwareModel,
        hashrate: Number(hashrate),
        hashrateUnit,
        powerWatts: Number(powerWatts),
        dailyYieldUsdt: Number(dailyYieldUsdt),
        poolEndpoint,
        assignedWalletId: assignedWalletId || wallets[0]?.id,
        autoPayoutThresholdUsdt: Number(threshold),
      });
      setName('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-server-title"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3
            id="add-server-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Provision Mining Server Node
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Node Identifier
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. ZRH-Rack-05 Hydro"
                required
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Facility Region
              </label>
              <input
                type="text"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Mining Algorithm
              </label>
              <select
                value={algorithm}
                onChange={(e) => handleAlgorithmChange(e.target.value as RigAlgorithm)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              >
                <option value="SHA-256">SHA-256 (Auto-swap TRC20)</option>
                <option value="kHeavyHash">kHeavyHash (Auto-swap TRC20)</option>
                <option value="Scrypt">Scrypt (Auto-swap TRC20)</option>
                <option value="EtHash">EtHash (Auto-swap TRC20)</option>
                <option value="RandomX">RandomX (Auto-swap TRC20)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Hardware Cluster
              </label>
              <input
                type="text"
                value={hardwareModel}
                onChange={(e) => setHardwareModel(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Hashrate ({hashrateUnit})
              </label>
              <input
                type="number"
                step="0.1"
                min="1"
                value={hashrate}
                onChange={(e) => setHashrate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Power (Watts)
              </label>
              <input
                type="number"
                min="100"
                value={powerWatts}
                onChange={(e) => setPowerWatts(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Est. Yield (USDT/d)
              </label>
              <input
                type="number"
                step="0.1"
                min="1"
                value={dailyYieldUsdt}
                onChange={(e) => setDailyYieldUsdt(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Assigned TRC20 Payout Wallet
              </label>
              <select
                value={assignedWalletId}
                onChange={(e) => setAssignedWalletId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label} ({shortenAddress(w.address, 5, 4)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Auto-Payout Threshold (USDT)
              </label>
              <input
                type="number"
                min="10"
                step="5"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Stratum Pool Endpoint
            </label>
            <input
              type="text"
              value={poolEndpoint}
              onChange={(e) => setPoolEndpoint(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
            />
          </div>

          {error && (
            <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {submitting ? 'Provisioning...' : 'Deploy Mining Server'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
