import { QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { registerSW } from 'virtual:pwa-register'
import { router } from './app/router.tsx'
import { useUi } from './app/ui.ts'
import { Toasts } from './components/ui/overlay.tsx'
import { start } from './lib/api.ts'
import { queryClient } from './lib/live.ts'
import './styles/app.css'

document.documentElement.lang = useUi.getState().lang
void start()
if (import.meta.env.PROD) registerSW({ immediate: true })
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user"><RouterProvider router={router} /><Toasts /></MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
)
