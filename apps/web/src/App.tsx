import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom"
import { Layout } from "./components/Layout"
import { AppProvider, useApp } from "./context/AppContext"
import { AdminPrintersPage } from "./pages/AdminPrintersPage"
import { AdminStoresPage } from "./pages/AdminStoresPage"
import { DocumentsPage } from "./pages/DocumentsPage"
import { GuidePage } from "./pages/GuidePage"
import { LabelsPage } from "./pages/LabelsPage"
import { LoginPage } from "./pages/LoginPage"
import { PickingPage } from "./pages/PickingPage"
import { QueuePage } from "./pages/QueuePage"

function AppRoutes() {
  const { user, loading } = useApp()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <div className="text-base font-bold animate-pulse">Chargement d'Intercom…</div>
      </div>
    )
  }

  if (!user) {
    return <LoginPage />
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<QueuePage />} />
        <Route path="/orders/:orderId" element={<PickingPage />} />
        <Route path="/labels" element={<LabelsPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/admin/stores" element={<AdminStoresPage />} />
        <Route path="/admin/printers" element={<AdminPrintersPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  )
}
