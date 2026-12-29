import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

// Replaying the WebGL tree in development bakes the entire material library twice.
createRoot(document.getElementById('root')!).render(<App />);
