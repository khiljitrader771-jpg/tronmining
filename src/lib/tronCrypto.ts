import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import bs58 from 'bs58';

export const USDT_TRC20_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

export interface GeneratedTronKeypair {
  privateKeyHex: string;
  publicKeyHex: string;
  hexAddress: string;
  base58Address: string;
}

function doubleSha256(bytes: Uint8Array): Uint8Array {
  return sha256(sha256(bytes));
}

export function hexAddressToBase58(hexAddress: string): string {
  const cleanHex = hexAddress.startsWith('0x') ? hexAddress.slice(2) : hexAddress;
  const addrBytes = hexToBytes(cleanHex);
  const checksum = doubleSha256(addrBytes).slice(0, 4);
  const full = new Uint8Array(addrBytes.length + 4);
  full.set(addrBytes, 0);
  full.set(checksum, addrBytes.length);
  return bs58.encode(full);
}

export function base58ToHexAddress(base58Address: string): string | null {
  try {
    const decoded = bs58.decode(base58Address.trim());
    if (decoded.length !== 25) return null;
    if (decoded[0] !== 0x41) return null;
    const payload = decoded.slice(0, 21);
    const checksum = decoded.slice(21, 25);
    const expected = doubleSha256(payload).slice(0, 4);
    for (let i = 0; i < 4; i++) {
      if (checksum[i] !== expected[i]) return null;
    }
    return bytesToHex(payload).toUpperCase();
  } catch {
    return null;
  }
}

export function isValidTronAddress(address: string): boolean {
  if (!address || typeof address !== 'string') return false;
  const trimmed = address.trim();
  if (!trimmed.startsWith('T') || trimmed.length !== 34) return false;
  return base58ToHexAddress(trimmed) !== null;
}

export function deriveTronAddressFromPrivateKey(privateKeyHex: string): GeneratedTronKeypair {
  const cleanPriv = privateKeyHex.trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(cleanPriv)) {
    throw new Error('Private key must be a 64-character hex string.');
  }
  const privBytes = hexToBytes(cleanPriv);
  const pubUncompressed = secp256k1.getPublicKey(privBytes, false); // 65 bytes
  const pub64 = pubUncompressed.slice(1); // 64 bytes
  const hash = keccak_256(pub64); // 32 bytes
  const addr20 = hash.slice(12); // last 20 bytes

  const payload = new Uint8Array(21);
  payload[0] = 0x41; // TRON mainnet prefix
  payload.set(addr20, 1);

  const hexAddress = bytesToHex(payload).toUpperCase();
  const base58Address = hexAddressToBase58(hexAddress);

  return {
    privateKeyHex: cleanPriv,
    publicKeyHex: bytesToHex(pubUncompressed),
    hexAddress,
    base58Address,
  };
}

export function generateTronKeypair(): GeneratedTronKeypair {
  const privBytes = secp256k1.utils.randomSecretKey();
  return deriveTronAddressFromPrivateKey(bytesToHex(privBytes));
}

export function shortenAddress(address: string, left = 8, right = 6): string {
  if (!address) return '';
  if (address.length <= left + right + 3) return address;
  return `${address.slice(0, left)}...${address.slice(-right)}`;
}
