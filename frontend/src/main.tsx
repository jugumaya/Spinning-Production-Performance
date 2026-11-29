/**
 * Client-side React entry point mounting the root <App /> shell and Tailwind/global styles.
 */
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
