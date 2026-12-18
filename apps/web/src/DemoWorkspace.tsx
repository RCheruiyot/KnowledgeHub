import { useEffect, useState } from 'react';
import { Dashboard } from './Dashboard';
import { createDemoAuth, releaseDemo } from './demo';

export function DemoWorkspace() {
  const [auth, setAuth] = useState(createDemoAuth);
  useEffect(() => () => releaseDemo(auth), [auth.token]);
  return <Dashboard auth={auth} onUserChanged={user => setAuth(current => ({ ...current, user }))}
    onSignOut={() => { window.location.hash = '/home'; }} />;
}
