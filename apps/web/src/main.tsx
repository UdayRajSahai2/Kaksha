import '@fontsource/host-grotesk/400.css';
import '@fontsource/host-grotesk/500.css';
import '@fontsource/host-grotesk/600.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import './styles/app.css';
import './styles/explore.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { ErrorBoundary } from './app/ErrorBoundary.tsx';
import { Layout } from './app/Layout.tsx';
import { useMode } from './lib/useMode.ts';
import { NotFound } from './views/NotFound.tsx';

// Each view is its own chunk, so the first page does not wait for the others' code.
const ConjunctionsView = lazy(() =>
  import('./views/ConjunctionsView.tsx').then((m) => ({ default: m.ConjunctionsView })),
);
const DocPage = lazy(() => import('./views/DocPage.tsx').then((m) => ({ default: m.DocPage })));
const GlobeView = lazy(() => import('./views/GlobeView.tsx').then((m) => ({ default: m.GlobeView })));
const IndustryView = lazy(() =>
  import('./views/IndustryView.tsx').then((m) => ({ default: m.IndustryView })),
);
const OrbitHistoryView = lazy(() =>
  import('./views/OrbitHistoryView.tsx').then((m) => ({ default: m.OrbitHistoryView })),
);
const PassesView = lazy(() => import('./views/PassesView.tsx').then((m) => ({ default: m.PassesView })));
const SkyView = lazy(() => import('./views/SkyView.tsx').then((m) => ({ default: m.SkyView })));
const SolarView = lazy(() => import('./views/SolarView.tsx').then((m) => ({ default: m.SolarView })));
const TelemetryView = lazy(() =>
  import('./views/TelemetryView.tsx').then((m) => ({ default: m.TelemetryView })),
);
const Workbench = lazy(() => import('./views/Workbench.tsx').then((m) => ({ default: m.Workbench })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function PageLoading() {
  return (
    <main id="main" className="container main" aria-busy="true">
      <span className="loading-line" role="status">
        <span className="spinner" aria-hidden="true" />
        Loading…
      </span>
    </main>
  );
}

function App() {
  const { mode, toggle } = useMode();
  const { pathname } = useLocation();
  return (
    <Layout mode={mode} onToggleMode={toggle}>
      <ErrorBoundary key={pathname}>
        <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<GlobeView mode={mode} />} />
            <Route path="/sky" element={<SkyView />} />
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
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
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
