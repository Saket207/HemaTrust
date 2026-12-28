/// <reference types="vite/client" />
/**
 * True only in the demo build (`vite build --mode demo`, which reads .env.demo).
 * In that build there is no server: the identity engine runs in the browser and
 * the audit chain is simulated.
 */
export const IS_DEMO: boolean = import.meta.env.VITE_DEMO === '1';

/** Shown wherever a network name is shown, so nobody mistakes it for a real chain. */
export const DEMO_CHAIN_NAME = 'Demo chain (simulated)';
/** Made-up chain id. It does not belong to any real network. */
export const DEMO_CHAIN_ID = 999000111;
export const DEMO_CONTRACT_ADDRESS = '0xdec0de00000000000000000000000000000000c0';
export const DEMO_WALLET_ADDRESS = '0xdec0de0000000000000000000000000000000001';
export const DEMO_SYSTEM_ADDRESS = '0xdec0de0000000000000000000000000000000002';
