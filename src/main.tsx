import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { startAutoFit } from './ui/autoFit';
import { startPresence } from './ui/presence';
import { startScanlines } from './ui/retro';
import './fonts.css';
import './index.css';

startAutoFit();
startPresence();
startScanlines();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
