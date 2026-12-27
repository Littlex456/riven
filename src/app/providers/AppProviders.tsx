import type { ReactNode } from 'react';
import { ErrorBoundary } from '../../components/feedback/ErrorBoundary';
import { ThemeProvider } from './ThemeProvider';
import { FirebaseProvider } from './FirebaseProvider';
import { GestureProvider } from './GestureProvider';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <FirebaseProvider>
          <GestureProvider>{children}</GestureProvider>
        </FirebaseProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
