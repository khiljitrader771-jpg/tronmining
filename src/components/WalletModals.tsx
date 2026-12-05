import { Check, Copy, ExternalLink, Eye, EyeOff, KeyRound, QrCode, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isValidTronAddress, shortenAddress, USDT_TRC20_CONTRACT } from '../lib/tronCrypto';
import type { NetworkTelemetry, Trc20Wallet } from '../shared/types';
import { QrCodeCanvas } from './QrCodeCanvas';

interface CreateWalletModalProps {
  open: boolean;
  onClose: () => void;
  onGenerate: (label: string, role: Trc20Wallet['role']) => Promise<void>;
  onWatch: (label: string, address: string, role: Trc20Wallet['role']) => Promise<void>;
  onImportKey: (label: string, privateKeyHex: string, role: Trc20Wallet['role']) => Promise<void>;
}

export function CreateWalletModal({
  open,
  onClose,
  onGenerate,
  onWatch,
  onImportKey,
}: CreateWalletModalProps) {
  const [mode, setMode] = useState<'generate' | 'watch' | 'import'>('generate');
  const [label, setLabel] = useState('');
  const [role, setRole] = useState<Trc20Wallet['role']>('custom');
  const [address, setAddress] = useState('');
  const [privKey, setPrivKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const addressValid = address.trim().length === 0 ? null : isValidTronAddress(address.trim());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'generate') {
        await onGenerate(label || 'Mining Payout Node', role);
      } else if (mode === 'watch') {
        if (!isValidTronAddress(address.trim())) {
          throw new Error('Enter a valid 34-character TRC20 address starting with T.');
        }
        await onWatch(label || 'Watched TRC20 Wallet', address.trim(), role);
      } else {
        await onImportKey(label || 'Imported TRC20 Key', privKey.trim(), role);
      }
      setLabel('');
      setAddress('');
      setPrivKey('');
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
      aria-labelledby="create-wallet-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3
            id="create-wallet-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Add TRC20 Wallet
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

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
            {[
              { id: 'generate', label: 'Generate Key' },
              { id: 'watch', label: 'Watch Address' },
              { id: 'import', label: 'Import Hex' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id as typeof mode);
                  setError(null);
                }}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  mode === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Wallet Label
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={
                mode === 'watch' ? 'e.g. Binance Hot Payout' : 'e.g. EU Cluster Payout Wallet'
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:border-red-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Vault Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Trc20Wallet['role'])}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:border-red-500"
            >
              <option value="primary_payout">Primary Payout Receiver</option>
              <option value="cold_reserve">Cold Reserve</option>
              <option value="ops_gas">Operations & TRX Gas</option>
              <option value="custom">Custom Pool Wallet</option>
            </select>
          </div>

          {mode === 'watch' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  TRON Mainnet Address (Base58Check)
                </label>
                {addressValid !== null && (
                  <span
                    className={`text-xs font-medium ${
                      addressValid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                    }`}
                  >
                    {addressValid ? 'Valid TRC20 Checksum' : 'Invalid Checksum'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"
                required
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:border-red-500"
              />
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Queries live USDT-TRC20, TRX, Energy, and Bandwidth directly from TronGrid.
              </p>
            </div>
          )}

          {mode === 'import' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Secp256k1 Private Key (64 Hex Characters)
              </label>
              <input
                type="password"
                value={privKey}
                onChange={(e) => setPrivKey(e.target.value)}
                placeholder="64-character hexadecimal private key"
                required
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:border-red-500"
              />
            </div>
          )}

          {mode === 'generate' && (
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
              Generates a cryptographic secp256k1 keypair and derives a genuine TRON mainnet
              Base58Check address starting with <span className="font-mono text-slate-900 dark:text-slate-200">T</span>.
            </p>
          )}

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
              {submitting
                ? 'Processing...'
                : mode === 'generate'
                  ? 'Create TRC20 Wallet'
                  : mode === 'watch'
                    ? 'Track & Sync Address'
                    : 'Import Key'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface TransferModalProps {
  open: boolean;
  wallets: Trc20Wallet[];
  initialFromWalletId?: string;
  network: NetworkTelemetry;
  onClose: () => void;
  onTransfer: (payload: {
    fromWalletId: string;
    toAddress: string;
    amount: number;
    note?: string;
  }) => Promise<void>;
}

export function TransferModal({
  open,
  wallets,
  initialFromWalletId,
  network,
  onClose,
  onTransfer,
}: TransferModalProps) {
  const [fromWalletId, setFromWalletId] = useState(
    initialFromWalletId || wallets[0]?.id || ''
  );
  const [toAddress, setToAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFromWalletId(initialFromWalletId || wallets[0]?.id || '');
      setError(null);
    }
  }, [open, initialFromWalletId, wallets]);

  if (!open) return null;

  const selectedWallet = wallets.find((w) => w.id === fromWalletId) || wallets[0];
  const availableUsdt = selectedWallet
    ? selectedWallet.miningBalanceUsdt + selectedWallet.onChain.usdtBalance
    : 0;
  const destValid = toAddress.trim().length === 0 ? null : isValidTronAddress(toAddress.trim());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onTransfer({
        fromWalletId: selectedWallet.id,
        toAddress: toAddress.trim(),
        amount: Number(amount),
        note,
      });
      setToAddress('');
      setAmount('');
      setNote('');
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
      aria-labelledby="transfer-modal-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3
            id="transfer-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Send USDT-TRC20 Payout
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
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Source Vault Wallet
            </label>
            <select
              value={selectedWallet?.id ?? ''}
              onChange={(e) => setFromWalletId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label} ({shortenAddress(w.address, 6, 4)}) —{' '}
                  {(w.miningBalanceUsdt + w.onChain.usdtBalance).toFixed(2)} USDT
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Destination TRC20 Address
              </label>
              {destValid !== null && (
                <span
                  className={`text-xs font-medium ${
                    destValid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                  }`}
                >
                  {destValid ? 'Valid T-Address' : 'Invalid TRC20 Address'}
                </span>
              )}
            </div>
            <input
              type="text"
              value={toAddress}
              onChange={(e) => setToAddress(e.target.value)}
              placeholder="Enter 34-char TRC20 address (T...)"
              required
              className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
            />
            {wallets.filter((w) => w.id !== selectedWallet?.id).length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Quick fill:</span>
                {wallets
                  .filter((w) => w.id !== selectedWallet?.id)
                  .map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setToAddress(w.address)}
                      className="text-slate-700 dark:text-slate-300 hover:text-red-500 underline underline-offset-2 cursor-pointer"
                    >
                      {w.label}
                    </button>
                  ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Amount (USDT-TRC20)
              </label>
              <button
                type="button"
                onClick={() => setAmount(availableUsdt.toFixed(2))}
                className="text-xs font-mono text-red-600 dark:text-red-400 hover:underline cursor-pointer"
              >
                Max: {availableUsdt.toFixed(2)} USDT
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
              className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Settlement Memo (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Colocation power invoice Q4"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
            />
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1.5 text-slate-600 dark:text-slate-400">
            <div className="flex items-center justify-between">
              <span>Estimated TRON Energy</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                {network.estimatedUsdtTransferEnergy.toLocaleString()} Energy
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Network Burn Fee (without staked TRX)</span>
              <span className="font-mono text-slate-900 dark:text-slate-200">
                ~{network.estimatedUsdtTransferFeeTrx} TRX ($
                {(network.estimatedUsdtTransferFeeTrx * network.trxPriceUsd).toFixed(2)})
              </span>
            </div>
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
              {submitting ? 'Confirming...' : 'Dispatch USDT-TRC20'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface WalletInspectModalProps {
  wallet: Trc20Wallet | null;
  onClose: () => void;
}

export function WalletInspectModal({ wallet, onClose }: WalletInspectModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [revealKey, setRevealKey] = useState(false);

  if (!wallet) return null;

  function copyValue(field: string, val: string) {
    navigator.clipboard.writeText(val);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1600);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspect-wallet-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-4 h-4 text-red-500" />
            <h3
              id="inspect-wallet-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {wallet.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setRevealKey(false);
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <QrCodeCanvas value={wallet.address} size={148} />
            <div className="flex-1 w-full space-y-3">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Deposit Address (TRON Mainnet · TRC20)
                </div>
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all flex-1">
                    {wallet.address}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyValue('addr', wallet.address)}
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                    aria-label="Copy TRC20 address"
                  >
                    {copiedField === 'addr' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Hex Address (41-Prefix)
                </div>
                <div className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate flex-1">
                    {wallet.hexAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyValue('hex', wallet.hexAddress)}
                    className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0 cursor-pointer"
                    aria-label="Copy hex address"
                  >
                    {copiedField === 'hex' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">On-Chain Bandwidth</div>
              <div className="mt-1 font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                {wallet.onChain.bandwidthRemaining.toLocaleString()} /{' '}
                {wallet.onChain.bandwidthLimit.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">On-Chain Energy</div>
              <div className="mt-1 font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                {wallet.onChain.energyRemaining.toLocaleString()} /{' '}
                {wallet.onChain.energyLimit.toLocaleString()}
              </div>
            </div>
          </div>

          {wallet.encryptedOrLocalPrivKey && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Secp256k1 Private Key</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRevealKey((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {revealKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {revealKey ? 'Hide' : 'Reveal'}
                </button>
              </div>
              {revealKey ? (
                <div className="flex items-center gap-2 p-2 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-mono text-slate-900 dark:text-slate-200 break-all flex-1">
                    {wallet.encryptedOrLocalPrivKey}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyValue('priv', wallet.encryptedOrLocalPrivKey!)}
                    className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                    aria-label="Copy private key"
                  >
                    {copiedField === 'priv' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                  <span>Hidden for shoulder-surfing protection. Never share mainnet keys.</span>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <a
              href={`https://tronscan.org/#/address/${wallet.address}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-500 transition-colors"
            >
              <span>Inspect on TronScan</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => {
                setRevealKey(false);
                onClose();
              }}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface AddUsdtModalProps {
  open: boolean;
  wallets: Trc20Wallet[];
  initialWalletId?: string;
  onClose: () => void;
  onDeposit: (payload: {
    walletId: string;
    amount: number;
    sourceAddress?: string;
    txHash?: string;
    note?: string;
  }) => Promise<void>;
  onSyncChain: (walletId: string) => Promise<void>;
}

export function AddUsdtModal({
  open,
  wallets,
  initialWalletId,
  onClose,
  onDeposit,
  onSyncChain,
}: AddUsdtModalProps) {
  const [tab, setTab] = useState<'credit' | 'receive'>('credit');
  const [walletId, setWalletId] = useState(initialWalletId || wallets[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [sourceAddress, setSourceAddress] = useState('');
  const [txHash, setTxHash] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setWalletId(initialWalletId || wallets[0]?.id || '');
      setError(null);
    }
  }, [open, initialWalletId, wallets]);

  if (!open) return null;

  const targetWallet = wallets.find((w) => w.id === walletId) || wallets[0];
  const srcValid =
    sourceAddress.trim().length === 0 ? null : isValidTronAddress(sourceAddress.trim());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!targetWallet) return;
    setError(null);
    setSubmitting(true);
    try {
      await onDeposit({
        walletId: targetWallet.id,
        amount: Number(amount),
        sourceAddress: sourceAddress.trim() || undefined,
        txHash: txHash.trim() || undefined,
        note: note.trim() || undefined,
      });
      setAmount('');
      setSourceAddress('');
      setTxHash('');
      setNote('');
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
      aria-labelledby="add-usdt-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3
            id="add-usdt-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Add TRC20 USDT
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

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setTab('credit');
                setError(null);
              }}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'credit'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Add USDT to Vault
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('receive');
                setError(null);
              }}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'receive'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              On-Chain Deposit QR
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Target TRC20 Wallet
            </label>
            <select
              value={targetWallet?.id ?? ''}
              onChange={(e) => setWalletId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label} ({shortenAddress(w.address, 6, 4)}) —{' '}
                  {(w.miningBalanceUsdt + w.onChain.usdtBalance).toFixed(2)} USDT
                </option>
              ))}
            </select>
          </div>

          {tab === 'credit' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Amount (USDT-TRC20)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[100, 500, 1000, 5000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmount(String(preset))}
                        className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-red-500/15 hover:text-red-500 transition-colors cursor-pointer"
                      >
                        +{preset}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Sender TRC20 Address (Optional)
                  </label>
                  {srcValid !== null && (
                    <span
                      className={`text-xs font-medium ${
                        srcValid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                      }`}
                    >
                      {srcValid ? 'Valid T-Address' : 'Invalid TRC20 Address'}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={sourceAddress}
                  onChange={(e) => setSourceAddress(e.target.value)}
                  placeholder="Optional T... sender address"
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Tx Hash (Optional)
                  </label>
                  <input
                    type="text"
                    value={txHash}
                    onChange={(e) => setTxHash(e.target.value)}
                    placeholder="64-hex TRON tx hash"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Deposit Memo (Optional)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Liquidity top-up"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                  />
                </div>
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
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {submitting ? 'Adding...' : 'Add TRC20 USDT'}
                </button>
              </div>
            </form>
          ) : (
            targetWallet && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <QrCodeCanvas value={targetWallet.address} size={140} />
                  <div className="flex-1 w-full space-y-3 text-xs">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400 mb-1">
                        Send only USDT (TRC20) to this TRON address
                      </div>
                      <div className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <span className="font-mono text-slate-900 dark:text-slate-100 break-all flex-1">
                          {targetWallet.address}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(targetWallet.address);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1500);
                          }}
                          className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                          aria-label="Copy address"
                        >
                          {copied ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Contract:{' '}
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {USDT_TRC20_CONTRACT}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={async () => {
                      setSyncing(true);
                      try {
                        await onSyncChain(targetWallet.id);
                      } finally {
                        setSyncing(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Checking TronGrid...' : 'Sync On-Chain Deposits'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
