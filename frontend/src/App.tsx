import React, { Suspense, lazy } from 'react';
import { AuthProvider } from './context/AuthContext';
import { InfoModalProvider } from './context/InfoModalContext';
import { ErrorBoundary } from './shell/ErrorBoundary';
import { useRoute } from './shell/routes';

// Each part loads only when it is opened, so the story page stays fast.
const StoryPage = lazy(() => import('./story/StoryPage'));
const ManualPage = lazy(() => import('./manual/ManualPage'));
const Workspace = lazy(() => import('./shell/Workspace'));

const Pages: React.FC = () => {
  const route = useRoute();
  if (route === 'home') return <StoryPage />;
  if (route === 'manual') return <ManualPage />;
  return <Workspace route={route} />;
};

export const App: React.FC = () => (
  <AuthProvider>
    <InfoModalProvider>
      <Suspense fallback={<div className="ht-loading" role="status">Opening HemaTrust...</div>}>
        <ErrorBoundary>
          <Pages />
        </ErrorBoundary>
      </Suspense>
    </InfoModalProvider>
  </AuthProvider>
);
