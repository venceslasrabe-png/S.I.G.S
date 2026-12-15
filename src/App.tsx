/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AuthGateView } from './components/AuthGateView';
import { ClinicWorkspace } from './components/ClinicWorkspace';

function AppRouter() {
  const { authReady, profileReady, firebaseUser, isActiveAccount } = useAuth();

  if (!authReady || !firebaseUser || !profileReady || !isActiveAccount) {
    return <AuthGateView />;
  }

  return <ClinicWorkspace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
