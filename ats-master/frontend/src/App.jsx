import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Signup from './pages/Signup'
import PrivacyPolicy from './pages/PrivacyPolicy'
import TermsOfService from './pages/TermsOfService'
import Dashboard from './pages/Dashboard'
import Candidates from './pages/Candidates'
import Applications from './pages/Applications'
import CandidateDetail from './pages/CandidateDetail'
import JobOpenings from './pages/JobOpenings'
import FollowUps from './pages/FollowUps'
import Exports from './pages/Exports'
import Users from './pages/Users'
import ChangePassword from './pages/ChangePassword'
import Settings from './pages/Settings'
import Support from './pages/Support'
import Help from './pages/Help'
import Bots from './pages/Bots'
import CandidateProfile from './pages/CandidateProfile'
import ErrorBoundary from './components/ErrorBoundary'

function ProtectedRoute({ children, roles }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.status && user.status !== 'active') return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return children
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
      <Route path="/terms-of-service" element={<TermsOfService />} />
      <Route path="/terms" element={<Navigate to="/terms-of-service" replace />} />
      <Route element={
        <ProtectedRoute>
          <Layout />
        </ProtectedRoute>
      }>
        <Route index element={<Dashboard />} />

        {/* Recruitment routes */}
        <Route path="candidates" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter']}><Candidates /></ProtectedRoute>
        } />
        <Route path="candidates/:id" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter']}><ErrorBoundary><CandidateProfile /></ErrorBoundary></ProtectedRoute>
        } />
        <Route path="applications" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter', 'interviewer']}><Applications /></ProtectedRoute>
        } />
        <Route path="applications/:id" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter', 'interviewer']}><ErrorBoundary><CandidateDetail /></ErrorBoundary></ProtectedRoute>
        } />
        <Route path="jobs" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter']}><JobOpenings /></ProtectedRoute>
        } />
        <Route path="follow-ups" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter']}><FollowUps /></ProtectedRoute>
        } />

        {/* Available to all roles */}
        <Route path="exports" element={<Exports />} />

        {/* User management — admin and recruiter lead only */}
        <Route path="users" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead']}><Users /></ProtectedRoute>
        } />

        <Route path="settings" element={
          <ProtectedRoute roles={['admin', 'recruiter_lead', 'recruiter', 'ai_specialist']}><Settings /></ProtectedRoute>
        } />

        {/* Change password — all authenticated users */}
        <Route path="change-password" element={<ChangePassword />} />

        {/* Support tickets — all roles */}
        <Route path="support" element={<Support />} />

        {/* Help / Documentation — all roles */}
        <Route path="help" element={<Help />} />

        {/* Bot Manager — admin and ai_specialist */}
        <Route path="bots" element={
          <ProtectedRoute roles={['admin', 'ai_specialist']}><ErrorBoundary><Bots /></ErrorBoundary></ProtectedRoute>
        } />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
        <Analytics />
        <SpeedInsights />
      </BrowserRouter>
    </AuthProvider>
  )
}
