import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import NavigationBridge from "./components/NavigationBridge.jsx";
import "./index.css";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import PublicOnlyRoute from "./components/PublicOnlyRoute.jsx";
import AppShell from "./components/AppShell.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import NotFound from "./pages/NotFound.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import lazyWithReload from "./utils/lazyWithReload.js";

// Las páginas con mapa cargan Leaflet: se descargan solo cuando se visitan.
const DeviceMap = lazyWithReload(() => import("./pages/DeviceMap.jsx"));
const DeviceLocation = lazyWithReload(() => import("./pages/DeviceLocation.jsx"));
const Account = lazyWithReload(() => import("./pages/Account.jsx"));

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <BrowserRouter>
          <NavigationBridge />
          <Routes>
            {/* Sin sesión, ProtectedRoute lleva al login */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />

            <Route element={<PublicOnlyRoute />}>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/dashboard/map" element={<DeviceMap />} />
                <Route path="/dashboard/devices/:deviceId/location" element={<DeviceLocation />} />
                <Route path="/account" element={<Account />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>
);
