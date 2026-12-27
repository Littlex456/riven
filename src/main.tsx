import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigErrorScreen } from './components/feedback/ConfigErrorScreen';
import { getFirebaseConfigSummary } from './lib/firebase/config';
import './index.css';

const rootEl = document.getElementById('root');

async function bootstrap(): Promise<void> {
  if (!rootEl) return;
  const root = createRoot(rootEl);

  const configSummary = getFirebaseConfigSummary();
  if (!configSummary.configured) {
    root.render(
      <StrictMode>
        <ConfigErrorScreen missingVars={configSummary.missingVars} />
      </StrictMode>
    );
    return;
  }

  const { default: App } = await import('./app/App');
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

void bootstrap();
