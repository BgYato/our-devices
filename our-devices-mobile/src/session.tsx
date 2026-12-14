import * as SecureStore from "expo-secure-store";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError, apiRequest, setTokenRefresher } from "./api";
import { disableBackgroundReporting } from "./background/control";
import {
  authenticateWithOidc,
  endOidcSession,
  isRejectedRefresh,
  OidcTokens,
  refreshOidcTokens,
  revokeRefreshToken,
} from "./oidc";
import { User } from "./types";

const TOKEN_KEY = "ourdevices.auth-token";
const REFRESH_TOKEN_KEY = "ourdevices.refresh-token";

async function storeTokens(tokens: OidcTokens): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, tokens.accessToken);
  if (tokens.refreshToken) {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, tokens.refreshToken);
  } else {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  }
}

async function clearStoredTokens(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
}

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
  // Token vigente fuera del ciclo de render: las pantallas pueden seguir usando uno viejo.
  const tokenRef = useRef<string | null>(null);
  const refreshingRef = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    setTokenRefresher(async (rejectedToken) => {
      if (tokenRef.current && tokenRef.current !== rejectedToken) return tokenRef.current;
      // Una sola renovación a la vez: el refresh token rota y reusarlo cierra la sesión.
      refreshingRef.current ??= (async () => {
        const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
        if (!refreshToken) return null;
        let tokens: OidcTokens;
        try {
          tokens = await refreshOidcTokens(refreshToken);
        } catch (error) {
          if (!isRejectedRefresh(error)) throw error; // sin red: se conserva la sesión
          await clearStoredTokens();
          tokenRef.current = null;
          return null;
        }
        await storeTokens(tokens);
        tokenRef.current = tokens.accessToken;
        setToken(tokens.accessToken);
        return tokens.accessToken;
      })().finally(() => {
        refreshingRef.current = null;
      });
      return refreshingRef.current;
    });
    return () => setTokenRefresher(null);
  }, []);

  const signIn = useCallback(async () => {
    const tokens = await authenticateWithOidc();
    const currentUser = await apiRequest<User>("/users/me", { token: tokens.accessToken });
    await storeTokens(tokens);
    tokenRef.current = tokens.accessToken;
    setToken(tokens.accessToken);
    setUser(currentUser);
  }, []);

  const signOut = useCallback(async (endCentralSession = false) => {
    // Al cerrar sesión el teléfono deja de reportar también en segundo plano.
    await disableBackgroundReporting(token).catch((error: unknown) => {
      console.warn("No se pudo detener el reporte en segundo plano:", error);
    });
    const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    await clearStoredTokens();
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    if (refreshToken) {
      await revokeRefreshToken(refreshToken).catch((error: unknown) => {
        console.warn("No se pudo revocar la sesión en Cuenta bgyato:", error);
      });
    }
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
        tokenRef.current = savedToken;
        // Si el access token venció, apiRequest lo renueva con el refresh token guardado.
        const currentUser = await apiRequest<User>("/users/me", { token: savedToken });
        if (active) {
          setToken(tokenRef.current);
          setUser(currentUser);
        }
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          tokenRef.current = null;
          await clearStoredTokens();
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
