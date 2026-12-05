import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { vaultStore } from './server/store.ts';
import { fetchNetworkTelemetry, syncTronAddressOnChain } from './server/tronNetwork.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '1mb' }));

  // API Routes
  app.get('/api/state', async (_req, res) => {
    try {
      const network = await fetchNetworkTelemetry();
      res.json({
        state: vaultStore.getState(),
        network,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/network', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const network = await fetchNetworkTelemetry(force);
      res.json(network);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/tron/sync', async (req, res) => {
    try {
      const { address } = req.body as { address?: string };
      if (!address) {
        res.status(400).json({ error: 'TRC20 address is required.' });
        return;
      }
      const snapshot = await syncTronAddressOnChain(address);
      res.json({ snapshot });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wallets/generate', async (req, res) => {
    try {
      const { label, role } = req.body as { label?: string; role?: any };
      const wallet = vaultStore.generateWallet(label ?? 'New TRC20 Wallet', role ?? 'custom');
      res.json({ wallet, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wallets/watch', async (req, res) => {
    try {
      const { label, address, role } = req.body as {
        label?: string;
        address?: string;
        role?: any;
      };
      if (!address) {
        res.status(400).json({ error: 'TRC20 address is required.' });
        return;
      }
      const wallet = vaultStore.watchWallet(label ?? 'Watched Wallet', address, role ?? 'custom');
      // Immediately attempt live on-chain sync
      try {
        await vaultStore.syncWalletOnChain(wallet.id);
      } catch {
        // Non-fatal if TronGrid rate-limits
      }
      res.json({ wallet, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wallets/import-key', async (req, res) => {
    try {
      const { label, privateKeyHex, role } = req.body as {
        label?: string;
        privateKeyHex?: string;
        role?: any;
      };
      if (!privateKeyHex) {
        res.status(400).json({ error: 'Private key hex is required.' });
        return;
      }
      const wallet = vaultStore.importPrivateKeyWallet(
        label ?? 'Imported TRC20 Wallet',
        privateKeyHex,
        role ?? 'custom'
      );
      try {
        await vaultStore.syncWalletOnChain(wallet.id);
      } catch {
        // Non-fatal
      }
      res.json({ wallet, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wallets/:id/sync', async (req, res) => {
    try {
      const wallet = await vaultStore.syncWalletOnChain(req.params.id);
      res.json({ wallet, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/wallets/:id', (req, res) => {
    try {
      vaultStore.deleteWallet(req.params.id);
      res.json({ state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wallets/deposit', (req, res) => {
    try {
      const { walletId, amount, sourceAddress, txHash, note } = req.body as {
        walletId: string;
        amount: number;
        sourceAddress?: string;
        txHash?: string;
        note?: string;
      };
      const tx = vaultStore.depositUsdt({ walletId, amount, sourceAddress, txHash, note });
      res.json({ transaction: tx, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/wallets/transfer', (req, res) => {
    try {
      const { fromWalletId, toAddress, amount, note } = req.body as {
        fromWalletId: string;
        toAddress: string;
        amount: number;
        note?: string;
      };
      const tx = vaultStore.transferUsdt({ fromWalletId, toAddress, amount, note });
      res.json({ transaction: tx, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/servers', (req, res) => {
    try {
      const server = vaultStore.addServer(req.body);
      res.json({ server, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/servers/:id', (req, res) => {
    try {
      const server = vaultStore.updateServer(req.params.id, req.body);
      res.json({ server, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/servers/:id', (req, res) => {
    try {
      vaultStore.deleteServer(req.params.id);
      res.json({ state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/servers/:id/sweep', (req, res) => {
    try {
      const tx = vaultStore.sweepServerPayout(req.params.id);
      res.json({ transaction: tx, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/servers/sweep-all', (_req, res) => {
    try {
      const transactions = vaultStore.sweepAllEligible();
      res.json({ transactions, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/payout-rules/:id', (req, res) => {
    try {
      const rule = vaultStore.togglePayoutRule(req.params.id, req.body?.enabled);
      res.json({ rule, state: vaultStore.getState() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/tick', (_req, res) => {
    try {
      const state = vaultStore.tickMiningTelemetry();
      res.json({ state });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TronRig Vault listening on http://localhost:${PORT}`);
  });
}

startServer();
