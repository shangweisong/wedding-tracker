import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import { LocaleProvider } from './i18n/index.jsx'
import { AdminApp, RsvpPage, WeddingPage, WishesWrappedPage, RunsheetPage } from './routes.jsx'
import { ErrorBoundary, PageLoader, NotFoundPage } from './shared/AppShellFallbacks.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<AdminApp />} />
            {/* Public pages are multilingual (EN / 中文); admin + emails stay English. */}
            <Route path="/rsvp" element={<LocaleProvider><RsvpPage /></LocaleProvider>} />
            <Route path="/wedding/:slug" element={<LocaleProvider><WeddingPage /></LocaleProvider>} />
            <Route path="/wishes-wrapped" element={<WishesWrappedPage />} />
            <Route path="/runsheet/:slug" element={<LocaleProvider><RunsheetPage /></LocaleProvider>} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
