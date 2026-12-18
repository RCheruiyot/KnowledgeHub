import { lazy, Suspense, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '@radix-ui/themes/styles.css';
import './cursors.css';
import { Theme } from '@radix-ui/themes';
import { Auth, AuthUser } from './api';
import { AuthScreen } from './AuthScreen';
import { LandingPage } from './LandingPage';

const Dashboard = lazy(async () => ({ default: (await import('./Dashboard')).Dashboard }));
const DemoWorkspace = lazy(async () => ({ default: (await import('./DemoWorkspace')).DemoWorkspace }));

function subscribeToRoute(change: () => void) {
  window.addEventListener('hashchange', change);
  return () => window.removeEventListener('hashchange', change);
}

function App() {
  const route = useSyncExternalStore(subscribeToRoute, () => window.location.hash);
  const [auth, setAuth] = useState<Auth | null>(() => {
    const storedAuth = localStorage.getItem('atlas-auth');
    return storedAuth ? JSON.parse(storedAuth) : null;
  });

  function handleUserChanged(user: AuthUser) {
    setAuth((current) => {
      if (!current) return current;
      const next = { ...current, user };
      localStorage.setItem('atlas-auth', JSON.stringify(next));
      return next;
    });
  }

  function handleSignOut() {
    localStorage.removeItem('atlas-auth');
    window.location.hash = '/home';
    setAuth(null);
  }

  return (
    <Theme appearance="light" accentColor="violet" grayColor="slate">
      {route === '#/demo' ? (
        <Suspense fallback={<div role="status">Opening the demo…</div>}>
          <DemoWorkspace />
        </Suspense>
      ) : auth && route !== '#/home' && route !== '#features' ? (
        <Suspense fallback={<div role="status">Loading your workspace…</div>}>
          <Dashboard auth={auth} onSignOut={handleSignOut} onUserChanged={handleUserChanged} />
        </Suspense>
      ) : route === '#/login' || route === '#/register' ? (
        <AuthScreen key={route} mode={route === '#/register' ? 'register' : 'login'} onAuthenticated={(next) => {
          window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/workspace');
          setAuth(next);
        }} />
      ) : (
        <LandingPage signedIn={!!auth} />
      )}
    </Theme>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
