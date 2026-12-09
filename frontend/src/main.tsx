/**
 * Client-side React entry point mounting the root <App /> shell and Tailwind/global styles.
 */
// React 19 concurrent root mounting API
import { createRoot } from 'react-dom/client';
// Root application shell with auth, routing, and API orchestration
import App from './App.tsx';
// Tailwind CSS v4 global design tokens and print stylesheet
import './index.css';

// Mount the EuroBangla IT SPA into the #root DOM container
createRoot(document.getElementById('root')!).render(<App />);
