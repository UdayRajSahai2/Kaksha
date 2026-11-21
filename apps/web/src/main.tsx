import '@fontsource/host-grotesk/400.css';
import '@fontsource/host-grotesk/500.css';
import '@fontsource/host-grotesk/600.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import './styles/app.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from './app/Layout.tsx';
import { useMode } from './lib/useMode.ts';
import { ConjunctionsView } from './views/ConjunctionsView.tsx';
import { DocPage } from './views/DocPage.tsx';
import { GlobeView } from './views/GlobeView.tsx';
import { IndustryView } from './views/IndustryView.tsx';
import { OrbitHistoryView } from './views/OrbitHistoryView.tsx';
import { PassesView } from './views/PassesView.tsx';
import { SolarView } from './views/SolarView.tsx';
import { TelemetryView } from './views/TelemetryView.tsx';
import { Workbench } from './views/Workbench.tsx';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function App() {
  const { mode, toggle } = useMode();
  return (
    <Layout mode={mode} onToggleMode={toggle}>
      <Routes>
        <Route path="/" element={<GlobeView mode={mode} />} />
        <Route path="/passes" element={<PassesView />} />
        <Route path="/conjunctions" element={<ConjunctionsView />} />
        <Route path="/telemetry" element={<TelemetryView mode={mode} />} />
        <Route path="/solar" element={<SolarView mode={mode} />} />
        <Route path="/industry" element={<IndustryView mode={mode} />} />
        <Route path="/sat/:noradId" element={<OrbitHistoryView mode={mode} />} />
        <Route path="/workbench" element={<Workbench mode={mode} />} />
        <Route path="/limits" element={<DocPage doc="limits" title="Known limits" />} />
        <Route path="/sources" element={<DocPage doc="sources" title="Data sources" />} />
        <Route path="/help" element={<DocPage doc="help" title="Help" />} />
      </Routes>
    </Layout>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
