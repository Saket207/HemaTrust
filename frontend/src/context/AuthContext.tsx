import React, { createContext, useContext, useEffect, useState } from 'react';
import { UserProfile, UserRole } from '../types';
import { api } from '../services/api';

interface AuthContextType {
  user: UserProfile | null;
  role: UserRole | null;
  loading: boolean;
  login: (username: string, password: string, walletAddress?: string) => Promise<void>;
  /** Demo build only: sign in with a role and no password. */
  enterDemo: (role: UserRole) => Promise<void>;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    api.setUnauthorizedHandler(() => setUser(null));
    if (!api.hasSession()) {
      setLoading(false);
      return;
    }
    api
      .getCurrentUser()
      .then(setUser)
      .catch(() => api.logout())
      .finally(() => setLoading(false));
  }, []);

  const login = async (username: string, password: string, walletAddress?: string) => {
    const res = await api.login(username, password, walletAddress);
    setUser(res.user);
  };

  const enterDemo = async (role: UserRole) => {
    const res = await api.enterDemo(role);
    setUser(res.user);
  };

  const logout = () => {
    api.logout();
    setUser(null);
  };

  const hasPermission = (perm: string) => user?.permissions.includes(perm) ?? false;

  return (
    <AuthContext.Provider value={{ user, role: user?.role ?? null, loading, login, enterDemo, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
