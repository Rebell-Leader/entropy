import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startClientSim } from './sim-client';
import './styles.css';

void startClientSim();

const rootElement = document.getElementById('root');
if (rootElement === null) throw new Error('missing #root element');
createRoot(rootElement).render(<App />);
