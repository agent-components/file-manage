import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Spin } from "antd";
import { AppShell, AuthGuard } from "@/app";

// Lazy load page components
const LoginPage = lazy(() =>
  import("@/pages/auth/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const FilesPage = lazy(() =>
  import("@/pages/files/FilesPage").then((m) => ({ default: m.FilesPage }))
);
const TrashPage = lazy(() =>
  import("@/pages/trash/TrashPage").then((m) => ({ default: m.TrashPage }))
);
const EmbedPreviewPage = lazy(() =>
  import("@/pages/embed/EmbedPreviewPage").then((m) => ({ default: m.EmbedPreviewPage }))
);

function PageLoader() {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        height: "100%",
        minHeight: "200px",
      }}
    >
      <Spin size="large" />
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <Suspense fallback={<PageLoader />}>
            <LoginPage />
          </Suspense>
        }
      />
      <Route
        path="/embed/:token"
        element={
          <Suspense fallback={<PageLoader />}>
            <EmbedPreviewPage />
          </Suspense>
        }
      />
      <Route
        path="/*"
        element={
          <AuthGuard>
            <AppShell>
              <Routes>
                <Route path="/" element={<Navigate to="/files" replace />} />
                <Route
                  path="/files"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <FilesPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/trash"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <TrashPage />
                    </Suspense>
                  }
                />
                <Route path="*" element={<Navigate to="/files" replace />} />
              </Routes>
            </AppShell>
          </AuthGuard>
        }
      />
    </Routes>
  );
}
