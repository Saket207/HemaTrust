import React, { useState } from 'react';
import { ArrowRight, BookOpen, FlaskConical, Microscope, Settings2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { IS_DEMO } from '../demo/isDemo';
import { Tube3D } from '../effects/Tube3D';
import { Logo } from '../components/Logo';
import { readableError } from '../utils/bloodValues';
import type { UserRole } from '../types';
import '../styles/workspace/login.css';

const ROLES: { role: UserRole; title: string; text: string; Icon: typeof Microscope }[] = [
  { role: 'LAB_TECHNICIAN', title: 'Enter as Lab technician', text: 'Add patients, check new samples', Icon: FlaskConical },
  { role: 'PATHOLOGIST', title: 'Enter as Pathologist', text: 'Also decide on stopped samples', Icon: Microscope },
  { role: 'ADMIN', title: 'Enter as Lab director', text: 'Everything, also the settings', Icon: Settings2 },
];

const DemoEntry: React.FC = () => {
  const { enterDemo } = useAuth();
  const [busy, setBusy] = useState<UserRole | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enter = async (role: UserRole) => {
    setBusy(role);
    setError(null);
    try {
      await enterDemo(role);
    } catch (err) {
      setError(readableError(err, 'The demo could not start. Reload the page and try again.'));
      setBusy(null);
    }
  };

  return (
    <>
      <h1>Choose who you are</h1>
      <p>This demo runs in your browser. All patients are made up. No password is needed.</p>
      <div className="wk-login-roles">
        {ROLES.map(({ role, title, text, Icon }) => (
          <button key={role} type="button" className="wk-login-role" onClick={() => enter(role)} disabled={busy !== null}>
            <Icon size={26} aria-hidden="true" />
            <span><b>{busy === role ? 'Opening...' : title}</b>{text}</span>
            <ArrowRight size={20} aria-hidden="true" />
          </button>
        ))}
      </div>
      {error && <p role="alert" className="wk-login-error">{error}</p>}
    </>
  );
};

const PasswordForm: React.FC = () => {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(readableError(err, 'Sign-in failed. Check the username and password.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <h1>Sign in to the lab</h1>
      <p>For lab staff. Every view and every change is written down.</p>
      <label>
        Username
        <input className="ht-input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
      </label>
      <label>
        Password
        <input className="ht-input" type="password" autoComplete="current-password" value={password}
          onChange={(e) => setPassword(e.target.value)} required />
      </label>
      {error && <p role="alert" className="wk-login-error">{error}</p>}
      <button className="ht-btn ht-btn-primary" type="submit" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
      {import.meta.env.DEV && (
        <p className="wk-login-hint">
          Test accounts, on a development server only: tech, pathologist, admin. The user manual tells you where to find the password.
        </p>
      )}
    </form>
  );
};

export const LoginView: React.FC = () => (
  <main className="wk-login">
    <section className="wk-login-scene">
      <a className="wk-login-brand" href="#home"><Logo size={44} /> HemaTrust</a>
      <Tube3D className="wk-login-tube" label="Whose blood"
        bed="?" />
      <p className="wk-login-line">The label says one name. The blood may say another.</p>
    </section>
    <section className="wk-login-desk">
      <div className="wk-login-card">{IS_DEMO ? <DemoEntry /> : <PasswordForm />}</div>
      <nav className="wk-login-links" aria-label="Learn more">
        <a href="#home">Read the story</a>
        <a href="#manual"><BookOpen size={18} aria-hidden="true" /> User manual</a>
      </nav>
    </section>
  </main>
);
