import { MotionConfig } from 'motion/react';
import { AppProviders } from './providers/AppProviders';
import { AppRouter } from './router';

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProviders>
        <AppRouter />
      </AppProviders>
    </MotionConfig>
  );
}

export default App;
