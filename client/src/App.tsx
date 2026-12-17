import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LoginGate } from './components/LoginGate';
import { ValetPortraitLightbox } from './components/ValetPortraitLightbox';
import { ValetProvider, useValet } from './context/ValetContext';
import { CareRotation } from './pages/CareRotation';
import { ClosetLedger } from './pages/ClosetLedger';
import { DailyPull } from './pages/DailyPull';
import { Onboarding } from './pages/Onboarding';
import { Settings } from './pages/Settings';

function AppRoutes() {
  const { loading, authStatus, settings } = useValet();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted">
        Loading Tansu...
      </div>
    );
  }

  if (authStatus && !authStatus.authenticated) {
    return <LoginGate />;
  }

  if (settings && !settings.onboarding_completed) {
    return <Onboarding />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DailyPull />} />
        <Route path="/closet" element={<ClosetLedger />} />
        <Route path="/care" element={<CareRotation />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ValetProvider>
        <AppRoutes />
        <ValetPortraitLightbox />
      </ValetProvider>
    </BrowserRouter>
  );
}

export default App;
