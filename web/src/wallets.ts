// Read-only Solana wallet connection through Wallet Standard (Phantom, Solflare, Backpack, …).
// We only read the public address of the first account: nothing is signed or sent.
import { getWallets } from '@wallet-standard/app';
import type { Wallet } from '@wallet-standard/base';
import { StandardConnect, type StandardConnectFeature } from '@wallet-standard/features';
import { useEffect, useState } from 'react';

const isSolanaWallet = (w: Wallet) =>
  w.chains.some((c) => c.startsWith('solana:')) && StandardConnect in w.features;

export function useSolanaWallets(): readonly Wallet[] {
  const [wallets, setWallets] = useState<readonly Wallet[]>(() =>
    getWallets().get().filter(isSolanaWallet),
  );
  useEffect(() => {
    const api = getWallets();
    const update = () => setWallets(api.get().filter(isSolanaWallet));
    const off = [api.on('register', update), api.on('unregister', update)];
    return () => off.forEach((f) => f());
  }, []);
  return wallets;
}

export async function connectAddress(wallet: Wallet): Promise<string | null> {
  const connect = (wallet.features as StandardConnectFeature)[StandardConnect].connect;
  const { accounts } = await connect();
  return accounts[0]?.address ?? null;
}
