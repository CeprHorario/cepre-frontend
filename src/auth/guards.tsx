import { Navigate, Outlet, useLocation } from "react-router-dom";
import type { Role } from "@/api/types";
import { LoadingScreen } from "@/components/ui/Spinner";
import { LoginPage } from "@/features/auth/LoginPage";
import { MaintenancePage } from "@/features/auth/MaintenancePage";
import { ROLE_HOME, useAuth } from "./AuthProvider";

/**
 * Raíz de la app: decide entre login, mantenimiento o el panel del rol.
 * Los administradores pueden entrar aunque el sistema esté en mantenimiento.
 */
export function SessionGate() {
  const { user, loading, status, connectionLost, retryConnection } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingScreen label="Verificando acceso…" />;

  const isAdmin = user?.role === "administrador";
  if (status?.maintenance && !isAdmin) {
    return <MaintenancePage message={status.message} endsAt={status.endsAt} />;
  }

  if (!user && connectionLost) return <ConnectionLost onRetry={retryConnection} />;
  if (!user) return <LoginPage />;

  const home = ROLE_HOME[user.role];
  if (!home) return <LoginPage unknownRole />;
  if (location.pathname === "/" || !location.pathname.startsWith(home)) return <Navigate to={home} replace />;

  return <>{connectionLost && <p role="status" className="sticky top-0 z-50 bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">Conexión inestable con el servidor. Tu sesión sigue activa; reintentando… <button type="button" className="font-semibold underline" onClick={retryConnection}>Reintentar ahora</button></p>}<Outlet /></>;
}

/** Sin respuesta del servidor al abrir la app: no es un cierre de sesión, se ofrece reintentar. */
function ConnectionLost({ onRetry }: { onRetry: () => void }) {
  return <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-ink-500" role="alert"><span className="text-sm">No se pudo conectar con el servidor. Tu sesión no se cerró.</span><button type="button" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold" onClick={onRetry}>Reintentar</button></div>;
}

/** Restringe una rama de rutas a ciertos roles */
export function RequireRole({ roles }: { roles: Role[] }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}
