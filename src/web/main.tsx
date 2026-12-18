import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startClientSim } from './sim-client';
import './styles.css';

async function boot(): Promise<void> {
  await startClientSim();
  const rootElement = document.getElementById('root');
  if (rootElement === null) throw new Error('missing #root element');
  createRoot(rootElement).render(<App />);
}

void boot();
