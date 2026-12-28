import React, { createContext, useContext, useEffect, useState } from 'react';
import { DEMO_CHAIN_ID, DEMO_CHAIN_NAME, DEMO_WALLET_ADDRESS, IS_DEMO } from '../demo/isDemo';

interface Web3ContextType {
  account: string | null;
  chainId: number | null;
  isMetaMaskInstalled: boolean;
  isConnected: boolean;
  connectWallet: () => Promise<void>;
  networkName: string;
}

const Web3Context = createContext<Web3ContextType | undefined>(undefined);

export const Web3Provider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [isMetaMaskInstalled, setIsMetaMaskInstalled] = useState<boolean>(false);

  useEffect(() => {
    if (IS_DEMO) {
      // No MetaMask in the demo: a built-in demo wallet signs on the simulated chain.
      setIsMetaMaskInstalled(true);
      setChainId(DEMO_CHAIN_ID);
      return;
    }
    const ethereum = (window as any).ethereum;
    if (ethereum && ethereum.isMetaMask) {
      setIsMetaMaskInstalled(true);
      // Check existing accounts
      ethereum.request({ method: 'eth_accounts' }).then((accounts: string[]) => {
        if (accounts && accounts.length > 0) {
          setAccount(accounts[0]);
        }
      });
      ethereum.request({ method: 'eth_chainId' }).then((idHex: string) => {
        setChainId(parseInt(idHex, 16));
      });

      const handleAccountsChanged = (accounts: string[]) => {
        setAccount(accounts.length > 0 ? accounts[0] : null);
      };

      const handleChainChanged = (idHex: string) => {
        setChainId(parseInt(idHex, 16));
      };

      ethereum.on('accountsChanged', handleAccountsChanged);
      ethereum.on('chainChanged', handleChainChanged);

      return () => {
        ethereum.removeListener('accountsChanged', handleAccountsChanged);
        ethereum.removeListener('chainChanged', handleChainChanged);
      };
    }
  }, []);

  const connectWallet = async () => {
    if (IS_DEMO) {
      setAccount(DEMO_WALLET_ADDRESS);
      return;
    }
    const ethereum = (window as any).ethereum;
    if (!ethereum) {
      alert('MetaMask extension is not installed. Please install it from metamask.io');
      return;
    }
    try {
      const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
      if (accounts && accounts.length > 0) {
        setAccount(accounts[0]);
      }
      const idHex = await ethereum.request({ method: 'eth_chainId' });
      setChainId(parseInt(idHex, 16));
    } catch (err: any) {
      console.error('Failed to connect MetaMask:', err);
    }
  };

  const getNetworkName = (id: number | null): string => {
    if (!id) return 'Disconnected';
    if (id === DEMO_CHAIN_ID) return DEMO_CHAIN_NAME;
    if (id === 31337) return 'Hardhat Localhost (31337)';
    if (id === 80002) return 'Polygon Amoy (80002)';
    if (id === 1) return 'Ethereum Mainnet (1)';
    return `Chain #${id}`;
  };

  return (
    <Web3Context.Provider
      value={{
        account,
        chainId,
        isMetaMaskInstalled,
        isConnected: !!account,
        connectWallet,
        networkName: getNetworkName(chainId),
      }}
    >
      {children}
    </Web3Context.Provider>
  );
};

export const useWeb3 = () => {
  const context = useContext(Web3Context);
  if (!context) throw new Error('useWeb3 must be used within a Web3Provider');
  return context;
};
