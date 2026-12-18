import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './providers/auth.provider.ts'
import { RequireAuth } from './auth/require_auth.ts'
import LoginPage from './pages/login.page.tsx'
import { ThemeProvider } from './providers/theme.provider.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <RequireAuth fallback={<LoginPage />}>
          <App />
        </RequireAuth>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>
)
