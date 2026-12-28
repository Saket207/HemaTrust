import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, FlaskConical, Link2, LogOut, Menu, ScrollText, TestTubes, Wallet, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWeb3 } from '../context/Web3Context';
import { IS_DEMO } from '../demo/isDemo';
import type { Route } from '../shell/routes';
import type { UserRole } from '../types';
import { Logo } from './Logo';
import '../styles/workspace/navbar.css';

interface NavbarProps {
  route: Route;
  onNavigate: (r: Route) => void;
  onOpenDemo: () => void;
}

const TABS: { route: Route; label: string; adminOnly?: boolean }[] = [
  { route: 'queue', label: 'Samples' },
  { route: 'audit', label: 'Audit log' },
  { route: 'vault', label: 'Proof on chain' },
  { route: 'monitoring', label: 'Accuracy' },
  { route: 'limitations', label: 'Limits' },
  { route: 'config', label: 'Settings', adminOnly: true },
  { route: 'manual', label: 'User manual' },
];

/** The pages people open most, one thumb away on a phone. The rest is in the menu. */
const QUICK: { route: Route; label: string; Icon: typeof Menu }[] = [
  { route: 'queue', label: 'Samples', Icon: TestTubes },
  { route: 'audit', label: 'Audit log', Icon: ScrollText },
  { route: 'vault', label: 'Proof', Icon: Link2 },
  { route: 'manual', label: 'Manual', Icon: BookOpen },
];

const ROLE_WORDS: Record<UserRole, string> = {
  LAB_TECHNICIAN: 'Lab technician',
  PATHOLOGIST: 'Pathologist',
  ADMIN: 'Lab director',
};

export const Navbar: React.FC<NavbarProps> = ({ route, onNavigate, onOpenDemo }) => {
  const { role, user, logout, hasPermission } = useAuth();
  const { isConnected, account, connectWallet, networkName } = useWeb3();
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const thumbButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      // Two menu buttons, one for phones: only the visible one takes the focus
      (menuButton.current?.offsetParent ? menuButton : thumbButton).current?.focus();
    };
    const onPress = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [open]);

  const go = (next: Route) => {
    setOpen(false);
    onNavigate(next);
  };

  return (
    <header className="wk-nav" ref={header} data-open={open}>
      <div className="wk-nav-top">
        <button type="button" className="wk-nav-brand" onClick={() => go('home')} aria-label="HemaTrust, back to the story">
          <Logo />
          <span>HemaTrust</span>
        </button>
        {IS_DEMO && <span className="wk-nav-demo">Demo<span>: made-up patients</span></span>}
        <button
          type="button" ref={menuButton} className="ht-btn wk-nav-toggle" onClick={() => setOpen(!open)}
          aria-expanded={open} aria-controls="wk-nav-panel"
        >
          {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />} Menu
        </button>
      </div>

      <div className="wk-nav-panel" id="wk-nav-panel">
        <nav className="wk-nav-tabs" aria-label="Workspace">
          {TABS.filter((tab) => !tab.adminOnly || role === 'ADMIN').map((tab) => (
            <button
              key={tab.route} type="button" className="wk-nav-tab" onClick={() => go(tab.route)}
              aria-current={route === tab.route ? 'page' : undefined}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="wk-nav-tools">
          {hasPermission('demo:run') && (
            <button type="button" className="ht-btn wk-nav-cases" onClick={() => { setOpen(false); onOpenDemo(); }}>
              <FlaskConical size={18} aria-hidden="true" /> Example cases
            </button>
          )}
          {isConnected ? (
            <span className="wk-nav-wallet" title={account ?? undefined}>
              <Wallet size={18} aria-hidden="true" />
              <span><b>{account?.slice(0, 6)}...{account?.slice(-4)}</b>{networkName}</span>
            </span>
          ) : (
            <button type="button" className="ht-btn" onClick={connectWallet}>
              <Wallet size={18} aria-hidden="true" /> Connect wallet
            </button>
          )}
          <span className="wk-nav-user">
            <b>{user?.name}</b>
            {role && ROLE_WORDS[role]}
          </span>
          <button type="button" className="ht-btn" onClick={logout}>
            <LogOut size={18} aria-hidden="true" /> Sign out
          </button>
        </div>
      </div>

      <nav className="wk-thumb" aria-label="Quick pages">
        {QUICK.map(({ route: to, label, Icon }) => (
          <button key={to} type="button" onClick={() => go(to)} aria-current={!open && route === to ? 'page' : undefined}>
            <Icon size={23} aria-hidden="true" /> {label}
          </button>
        ))}
        <button type="button" ref={thumbButton} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="wk-nav-panel">
          {open ? <X size={23} aria-hidden="true" /> : <Menu size={23} aria-hidden="true" />} Menu
        </button>
      </nav>
    </header>
  );
};
