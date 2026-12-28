import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Web3Provider } from '../context/Web3Context';
import { LoginView } from '../views/LoginView';
import { Navbar } from '../components/Navbar';
import { QueueView } from '../views/QueueView';
import { CaseDetailView } from '../views/CaseDetailView';
import { AuditExplorerView } from '../views/AuditExplorerView';
import { OnChainVerifiedView } from '../views/OnChainVerifiedView';
import { ModelMonitoringView } from '../views/ModelMonitoringView';
import { LimitationsView } from '../views/LimitationsView';
import { AdminConfigView } from '../views/AdminConfigView';
import { DemoScenarioRunner } from '../components/DemoScenarioRunner';
import { navigate, type Route } from './routes';

/** The working app: everything behind the sign-in. */
const Workspace: React.FC<{ route: Route }> = ({ route }) => {
  const { user, loading } = useAuth();
  const [caseId, setCaseId] = useState<string | null>(null);
  const [showDemo, setShowDemo] = useState(false);

  // The next person who signs in must not land on the case the last one had open.
  useEffect(() => { if (!user) setCaseId(null); }, [user]);

  if (loading) return <div className="ht-page">Loading...</div>;
  if (!user) return <LoginView />;

  const openCase = (id: string) => {
    setCaseId(id);
    navigate('queue');
  };
  const go = (next: Route) => {
    setCaseId(null);
    navigate(next);
  };

  return (
    <Web3Provider>
      <div className="ht-workspace">
        <Navbar route={route} onNavigate={go} onOpenDemo={() => setShowDemo(true)} />
        <main>
          {route === 'queue' &&
            (caseId ? (
              <CaseDetailView verificationId={caseId} onBack={() => setCaseId(null)} />
            ) : (
              <QueueView onSelectCase={openCase} />
            ))}
          {route === 'audit' && <AuditExplorerView />}
          {route === 'vault' && <OnChainVerifiedView onNavigateToAudit={() => go('audit')} />}
          {route === 'monitoring' && <ModelMonitoringView />}
          {route === 'limitations' && <LimitationsView />}
          {route === 'config' && <AdminConfigView />}
        </main>
        {showDemo && <DemoScenarioRunner onClose={() => setShowDemo(false)} onSelectCase={openCase} />}
      </div>
    </Web3Provider>
  );
};

export default Workspace;
