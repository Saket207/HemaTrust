/**
 * Web3 & Smart Contract Service for HemaTrust Audit Trail.
 * 
 * Handles real EVM blockchain interaction via MetaMask & ethers.js v6:
 * - MetaMask wallet connection and chain switching (Hardhat 31337 & Polygon Amoy 80002)
 * - Real transaction execution on HemaTrustAudit contract
 * - Real transaction receipt capture (txHash, blockNumber, gasUsed)
 * - On-chain cryptographic state queries (verifyReportHash, getVerification)
 */

import { ethers, BrowserProvider, Contract } from 'ethers';
import contractConfig from '../abi/HemaTrustAudit.json';
import {
  DEMO_CHAIN_ID,
  DEMO_CHAIN_NAME,
  DEMO_CONTRACT_ADDRESS,
  DEMO_WALLET_ADDRESS,
  IS_DEMO,
} from '../demo/isDemo';

export interface BlockchainTransactionReceipt {
  txHash: string;
  blockNumber: number;
  from: string;
  to: string;
  networkName: string;
  chainId: number;
  gasUsed: string;
  timestamp: string;
  explorerUrl: string;
}

export interface OnChainVerificationRecord {
  eventId: string;
  sampleRef: string;
  reportHash: string;
  eventType: string;
  modelVersion: string;
  score: number;
  hasScore: boolean;
  pathway: string;
  timestamp: number;
  actor: string;
  actorRole: string;
  notes: string;
}

export type TxProgressCallback = (step: number, title: string, details?: string) => void;

export interface RecordVerificationParams {
  eventId: string;
  sampleRef: string;
  reportHash: string;
  eventType: string;
  modelVersion: string;
  score: number | null;
  hasScore: boolean;
  pathway: string;
  actorRole: string;
  notes: string;
}

/** A bytes32 value stays as it is; any other text becomes its fingerprint. */
const isBytes32 = (value: string) => value.startsWith('0x') && value.length === 66;
const toEventId = (value: string) => (isBytes32(value) ? value : ethers.keccak256(ethers.toUtf8Bytes(value)));

export class Web3Service {
  private getEthereum(): any {
    if (typeof window !== 'undefined') {
      const eth = (window as any).ethereum;
      if (eth) {
        if (eth.providers && Array.isArray(eth.providers)) {
          const metaMaskProvider = eth.providers.find((p: any) => p.isMetaMask);
          if (metaMaskProvider) return metaMaskProvider;
        }
        return eth;
      }
    }
    return null;
  }

  public isMetaMaskAvailable(): boolean {
    const eth = this.getEthereum();
    return !!(eth && eth.isMetaMask);
  }

  public async getConnectedAccount(): Promise<string | null> {
    const eth = this.getEthereum();
    if (!eth) return null;
    try {
      const accounts = await eth.request({ method: 'eth_accounts' });
      return accounts && accounts.length > 0 ? accounts[0] : null;
    } catch {
      return null;
    }
  }

  public async requestAccounts(): Promise<string> {
    const eth = this.getEthereum();
    if (!eth) {
      throw new Error('MetaMask is not detected. Please install MetaMask extension from metamask.io and refresh.');
    }
    const accounts = await eth.request({ method: 'eth_requestAccounts' });
    if (!accounts || accounts.length === 0) {
      throw new Error('No account selected in MetaMask.');
    }
    return accounts[0];
  }

  public async getChainId(): Promise<number> {
    const eth = this.getEthereum();
    if (!eth) return 0;
    const chainIdHex = await eth.request({ method: 'eth_chainId' });
    return parseInt(chainIdHex, 16);
  }

  public async ensureNetwork(targetChainId: number = 31337): Promise<void> {
    const eth = this.getEthereum();
    if (!eth) return;

    const currentChainId = await this.getChainId();
    if (currentChainId === targetChainId) return;

    const targetHex = `0x${targetChainId.toString(16)}`;

    try {
      await eth.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: targetHex }],
      });
    } catch (switchError: any) {
      if (switchError.code === 4902 || switchError?.data?.originalError?.code === 4902) {
        if (targetChainId === 31337) {
          await eth.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: '0x7a69',
                chainName: 'Hardhat Localhost',
                nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
                rpcUrls: ['http://127.0.0.1:8545'],
              },
            ],
          });
        } else if (targetChainId === 80002) {
          await eth.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: '0x13882',
                chainName: 'Polygon Amoy Testnet',
                nativeCurrency: { name: 'MATIC', symbol: 'POL', decimals: 18 },
                rpcUrls: ['https://rpc-amoy.polygon.technology'],
                blockExplorerUrls: ['https://amoy.polygonscan.com/'],
              },
            ],
          });
        }
      } else {
        throw switchError;
      }
    }
  }

  public getContractAddress(chainId: number): string {
    if (chainId === 80002 && contractConfig.polygonAmoyAddress) {
      return contractConfig.polygonAmoyAddress;
    }
    return contractConfig.contractAddress;
  }

  public getExplorerUrl(txHash: string, chainId: number): string {
    if (chainId === 80002) {
      return `https://amoy.polygonscan.com/tx/${txHash}`;
    }
    return `http://127.0.0.1:8545/tx/${txHash}`;
  }

  /**
   * Submit real verification audit event to the Solidity smart contract via MetaMask.
   */
  public async recordVerificationOnChain(
    params: RecordVerificationParams,
    onProgress?: TxProgressCallback
  ): Promise<BlockchainTransactionReceipt> {
    onProgress?.(1, 'Preparing verification', 'Requesting MetaMask connection and validating cryptographic parameters...');

    const eth = this.getEthereum();
    if (!eth) {
      throw new Error('MetaMask is not installed. Please install MetaMask to interact with the blockchain.');
    }

    // Explicitly prompt MetaMask account selection if not connected
    const accounts = await eth.request({ method: 'eth_requestAccounts' });
    if (!accounts || accounts.length === 0) {
      throw new Error('No accounts selected in MetaMask.');
    }

    const provider = new BrowserProvider(eth);
    const signer = await provider.getSigner();
    const network = await provider.getNetwork();
    const chainId = Number(network.chainId);

    const contractAddress = this.getContractAddress(chainId);
    const contract = new Contract(contractAddress, contractConfig.abi, signer);

    onProgress?.(2, 'Generating SHA-256 fingerprint', `Hashing canonical record -> ${params.reportHash.slice(0, 16)}...`);

    // Ensure eventId is a valid 32-byte hex and unique
    let targetEventId = params.eventId;
    if (!targetEventId.startsWith('0x') || targetEventId.length !== 66) {
      targetEventId = ethers.keccak256(ethers.toUtf8Bytes(params.eventId));
    }

    // Check if this eventId is already written on-chain; if so, create a unique child eventId so it never reverts
    try {
      const existing = await contract.getVerification(targetEventId);
      if (existing && existing.timestamp && Number(existing.timestamp) > 0) {
        targetEventId = ethers.keccak256(ethers.toUtf8Bytes(`${params.eventId}_ANCHOR_${Date.now()}`));
      }
    } catch {
      // Not yet recorded, perfect
    }

    let targetSampleRef = params.sampleRef;
    if (!targetSampleRef.startsWith('0x') || targetSampleRef.length !== 66) {
      targetSampleRef = ethers.keccak256(ethers.toUtf8Bytes(params.sampleRef));
    }

    let targetReportHash = params.reportHash;
    if (!targetReportHash.startsWith('0x') || targetReportHash.length !== 66) {
      targetReportHash = ethers.sha256(ethers.toUtf8Bytes(params.reportHash));
    }

    // Format score into uint16 (0-1000 representing 0.0% to 100.0%)
    const scaledScore = params.hasScore && params.score !== null ? Math.round(params.score * 10) : 0;

    onProgress?.(3, 'Waiting for MetaMask approval', 'Please confirm the audit recording transaction in your MetaMask popup window...');

    // Trigger MetaMask transaction popup
    let txResponse;
    try {
      txResponse = await contract.recordVerification(
        targetEventId,
        targetSampleRef,
        targetReportHash,
        params.eventType,
        params.modelVersion,
        scaledScore,
        params.hasScore,
        params.pathway,
        params.actorRole || 'SYSTEM_WORKER',
        // Free text never goes on a public chain: only its SHA-256 fingerprint.
        params.notes ? 'sha256:' + ethers.sha256(ethers.toUtf8Bytes(params.notes)).slice(2) : ''
      );
    } catch (err: any) {
      if (err?.code === 'ACTION_REJECTED' || err?.info?.error?.code === 4001 || err?.message?.includes('user rejected')) {
        throw new Error('Transaction was cancelled in MetaMask.');
      }
      throw new Error(`MetaMask transaction error: ${err.reason || err.message || 'Contract call failed'}`);
    }

    onProgress?.(4, 'Transaction submitted', `Tx Hash: ${txResponse.hash.slice(0, 18)}... Broadcasting to network.`);

    onProgress?.(5, 'Waiting for blockchain confirmation', 'Waiting for block confirmation on EVM network...');

    const receipt = await txResponse.wait(1);
    if (!receipt || receipt.status !== 1) {
      throw new Error(`Transaction reverted on-chain. Tx Hash: ${txResponse.hash}`);
    }

    onProgress?.(6, 'Blockchain record confirmed', `Confirmed in Block #${receipt.blockNumber} with ${receipt.gasUsed?.toString() || '0'} gas.`);

    const networkName = chainId === 31337 ? 'Hardhat Localhost' : chainId === 80002 ? 'Polygon Amoy' : `Chain #${chainId}`;
    const explorerUrl = this.getExplorerUrl(receipt.hash, chainId);

    const resultReceipt: BlockchainTransactionReceipt = {
      txHash: receipt.hash,
      blockNumber: receipt.blockNumber,
      from: receipt.from,
      to: receipt.to || contractAddress,
      networkName,
      chainId,
      gasUsed: receipt.gasUsed?.toString() || '0',
      timestamp: new Date().toISOString(),
      explorerUrl,
    };

    onProgress?.(7, 'Audit record updated', 'Synchronizing cryptographic confirmation with HemaTrust ledger.');

    return resultReceipt;
  }

  /**
   * Cryptographic on-chain reconciliation check directly against the smart contract.
   */
  public async verifyHashOnChain(
    eventId: string,
    expectedHash: string
  ): Promise<{ matches: boolean; storedHash: string; onChainRecord?: OnChainVerificationRecord | null }> {
    const eth = this.getEthereum();
    let provider: BrowserProvider | ethers.JsonRpcProvider;

    if (eth) {
      provider = new BrowserProvider(eth);
    } else {
      provider = new ethers.JsonRpcProvider('http://127.0.0.1:8545');
    }

    const network = await provider.getNetwork();
    const chainId = Number(network.chainId);
    const contractAddress = this.getContractAddress(chainId);
    const contract = new Contract(contractAddress, contractConfig.abi, provider);

    let targetEventId = eventId;
    if (!targetEventId.startsWith('0x') || targetEventId.length !== 66) {
      targetEventId = ethers.keccak256(ethers.toUtf8Bytes(eventId));
    }

    let targetExpectedHash = expectedHash;
    if (!targetExpectedHash.startsWith('0x') || targetExpectedHash.length !== 66) {
      targetExpectedHash = ethers.sha256(ethers.toUtf8Bytes(expectedHash));
    }

    try {
      const [matches, storedHash] = await contract.verifyReportHash(targetEventId, targetExpectedHash);

      let record: OnChainVerificationRecord | null = null;
      try {
        const rawEvent = await contract.getVerification(targetEventId);
        if (rawEvent && rawEvent.timestamp && Number(rawEvent.timestamp) > 0) {
          record = {
            eventId: rawEvent.eventId,
            sampleRef: rawEvent.sampleRef,
            reportHash: rawEvent.reportHash,
            eventType: rawEvent.eventType,
            modelVersion: rawEvent.modelVersion,
            score: Number(rawEvent.score) / 10,
            hasScore: rawEvent.hasScore,
            pathway: rawEvent.pathway,
            timestamp: Number(rawEvent.timestamp),
            actor: rawEvent.actor,
            actorRole: rawEvent.actorRole,
            notes: rawEvent.notes,
          };
        }
      } catch {
        // Optional
      }

      return {
        matches: Boolean(matches),
        storedHash: String(storedHash),
        onChainRecord: record,
      };
    } catch (err: any) {
      throw new Error(`On-chain query failed: ${err.reason || err.message}`);
    }
  }
}

/**
 * Demo build: the same functions, but on a simulated chain that lives in this browser tab.
 * There is no MetaMask, no network and no real transaction, and the texts say so.
 */
class DemoWeb3Service extends Web3Service {
  private chain = async () => (await import('../demo/server')).demoChain;

  public isMetaMaskAvailable(): boolean {
    return true; // the built-in demo wallet
  }

  public async getConnectedAccount(): Promise<string | null> {
    return DEMO_WALLET_ADDRESS;
  }

  public async requestAccounts(): Promise<string> {
    return DEMO_WALLET_ADDRESS;
  }

  public async getChainId(): Promise<number> {
    return DEMO_CHAIN_ID;
  }

  public async ensureNetwork(): Promise<void> {
    /* there is only the demo chain */
  }

  public getContractAddress(): string {
    return DEMO_CONTRACT_ADDRESS;
  }

  public getExplorerUrl(): string {
    return ''; // a simulated record has no public page
  }

  public async recordVerificationOnChain(
    params: RecordVerificationParams,
    onProgress?: TxProgressCallback
  ): Promise<BlockchainTransactionReceipt> {
    const step = async (n: number, title: string, details: string) => {
      onProgress?.(n, title, details);
      await new Promise((done) => setTimeout(done, 350));
    };
    await step(1, 'Preparing the record', 'Demo mode: nothing is sent to a real blockchain.');
    await step(2, 'Making the SHA-256 fingerprint', `Fingerprint ${params.reportHash.slice(0, 16)}...`);
    await step(3, 'Signing with the demo wallet', 'In the real app, MetaMask asks you to confirm here.');
    await step(4, 'Record sent', `Writing to ${DEMO_CHAIN_NAME}.`);

    const chain = await this.chain();
    let eventId = toEventId(params.eventId);
    if (chain.find(eventId)) eventId = toEventId(`${params.eventId}_ANCHOR_${Date.now()}`);
    const entry = chain.record({
      event_id: eventId,
      sample_ref: toEventId(params.sampleRef),
      report_hash: isBytes32(params.reportHash)
        ? params.reportHash
        : ethers.sha256(ethers.toUtf8Bytes(params.reportHash)),
      event_type: params.eventType,
      model_version: params.modelVersion,
      score: params.hasScore && params.score !== null ? Math.round(params.score * 10) : 0,
      has_score: params.hasScore,
      pathway: params.pathway,
      actor: DEMO_WALLET_ADDRESS,
      actor_role: params.actorRole || 'SYSTEM_WORKER',
      notes: params.notes ? 'sha256:' + ethers.sha256(ethers.toUtf8Bytes(params.notes)).slice(2) : '',
    });

    await step(5, 'Waiting for the demo chain', 'The simulated chain adds a new block.');
    await step(6, 'Record stored on the demo chain', `Simulated block #${entry.block_number}.`);
    onProgress?.(7, 'Audit record updated', 'The audit list now shows this record.');
    return {
      txHash: entry.tx_hash,
      blockNumber: entry.block_number,
      from: entry.actor,
      to: DEMO_CONTRACT_ADDRESS,
      networkName: DEMO_CHAIN_NAME,
      chainId: DEMO_CHAIN_ID,
      gasUsed: '0', // no real transaction, so no gas
      timestamp: new Date(entry.timestamp * 1000).toISOString(),
      explorerUrl: '',
    };
  }

  public async verifyHashOnChain(
    eventId: string,
    expectedHash: string
  ): Promise<{ matches: boolean; storedHash: string; onChainRecord?: OnChainVerificationRecord | null }> {
    const entry = (await this.chain()).find(toEventId(eventId));
    if (!entry) return { matches: false, storedHash: ethers.ZeroHash, onChainRecord: null };
    return {
      matches: entry.report_hash.toLowerCase() === expectedHash.toLowerCase(),
      storedHash: entry.report_hash,
      onChainRecord: {
        eventId: entry.event_id,
        sampleRef: entry.sample_ref,
        reportHash: entry.report_hash,
        eventType: entry.event_type,
        modelVersion: entry.model_version,
        score: entry.score / 10,
        hasScore: entry.has_score,
        pathway: entry.pathway,
        timestamp: entry.timestamp,
        actor: entry.actor,
        actorRole: entry.actor_role,
        notes: entry.notes,
      },
    };
  }
}

export const web3Service: Web3Service = IS_DEMO ? new DemoWeb3Service() : new Web3Service();
