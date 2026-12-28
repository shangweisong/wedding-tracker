import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import './index.css'
import { LocaleProvider } from './i18n/index.jsx'
import { AdminApp, RsvpPage, WeddingPage, WishesWrappedPage, KeepsakePage, RunsheetPage, PayNowPage } from './routes.jsx'
import { ErrorBoundary, PageLoader, NotFoundPage } from './shared/AppShellFallbacks.jsx'
import { shouldRedirectToPay } from './lib/payRoute.js'

const ANGBAO_ENABLED = import.meta.env.VITE_ENABLE_ANGBAO !== 'false'

// Redirect legacy `/#pay` QR links to `/pay` before loading the AdminApp bundle.
// eslint-disable-next-line react-refresh/only-export-components
function RootRoute() {
  const { hash } = useLocation()
  if (shouldRedirectToPay(hash, ANGBAO_ENABLED)) {
    return <Navigate to="/pay" replace />
  }
  return <AdminApp />
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<RootRoute />} />
            <Route path="/pay" element={<PayNowPage />} />
            {/* Public pages are multilingual (EN / 中文); admin + emails stay English. */}
            <Route path="/rsvp" element={<LocaleProvider><RsvpPage /></LocaleProvider>} />
            <Route path="/wedding/:slug" element={<LocaleProvider><WeddingPage /></LocaleProvider>} />
            <Route path="/wishes-wrapped" element={<WishesWrappedPage />} />
            <Route path="/wishes-keepsake" element={<KeepsakePage />} />
            <Route path="/runsheet/:slug" element={<LocaleProvider><RunsheetPage /></LocaleProvider>} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
