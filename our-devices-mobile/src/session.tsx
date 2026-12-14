import * as SecureStore from "expo-secure-store";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ApiError, apiRequest } from "./api";
import { disableBackgroundReporting } from "./background/control";
import { authenticateWithOidc, endOidcSession } from "./oidc";
import { User } from "./types";

const TOKEN_KEY = "ourdevices.auth-token";

type SessionContextValue = {
  token: string | null;
  user: User | null;
  loading: boolean;
  restoreError: string;
  signIn: () => Promise<void>;
  signOut: (endCentralSession?: boolean) => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoreError, setRestoreError] = useState("");

  const signIn = useCallback(async () => {
    const accessToken = await authenticateWithOidc();
    const currentUser = await apiRequest<User>("/users/me", { token: accessToken });
    await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
    setToken(accessToken);
    setUser(currentUser);
  }, []);

  const signOut = useCallback(async (endCentralSession = false) => {
    // Al cerrar sesión el teléfono deja de reportar también en segundo plano.
    await disableBackgroundReporting(token).catch((error: unknown) => {
      console.warn("No se pudo detener el reporte en segundo plano:", error);
    });
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null);
    setUser(null);
    if (endCentralSession) {
      try {
        await endOidcSession();
      } catch (error) {
        console.warn("No se pudo cerrar la sesión de Cuenta bgyato en el navegador:", error);
      }
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const savedToken = await SecureStore.getItemAsync(TOKEN_KEY);
        if (!savedToken) return;
        const currentUser = await apiRequest<User>("/users/me", { token: savedToken });
        if (active) {
          setToken(savedToken);
          setUser(currentUser);
        }
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          await SecureStore.deleteItemAsync(TOKEN_KEY);
        } else if (active) {
          setRestoreError(
            error instanceof Error ? error.message : "No se pudo restaurar la sesión.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(
    () => ({ token, user, loading, restoreError, signIn, signOut }),
    [token, user, loading, restoreError, signIn, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession debe usarse dentro de SessionProvider.");
  return context;
}
