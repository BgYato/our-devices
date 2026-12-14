import * as AuthSession from "expo-auth-session";
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";

WebBrowser.maybeCompleteAuthSession();

const extra = Constants.expoConfig?.extra;
const issuer = typeof extra?.oidcIssuer === "string" ? extra.oidcIssuer.replace(/\/+$/, "") : "";
const clientId = typeof extra?.oidcClientId === "string" ? extra.oidcClientId : "";

function getRedirectUri(path: string): string {
  const scheme = Constants.expoConfig?.scheme;
  if (typeof scheme !== "string" || !scheme) {
    throw new Error("Falta configurar el esquema nativo de la app móvil.");
  }
  return AuthSession.makeRedirectUri({ scheme, path });
}

export type OidcTokens = { accessToken: string; refreshToken: string | null };

function requireConfiguration(): void {
  if (!issuer || !clientId) {
    throw new Error("Falta configurar Cuenta bgyato para la app móvil.");
  }
}

let discoveryPromise: Promise<AuthSession.DiscoveryDocument> | null = null;

function getDiscovery(): Promise<AuthSession.DiscoveryDocument> {
  discoveryPromise ??= AuthSession.fetchDiscoveryAsync(issuer).then((discovery) => {
    if (discovery.discoveryDocument?.issuer?.replace(/\/+$/, "") !== issuer) {
      throw new Error("El issuer OIDC no coincide con la configuración de la app.");
    }
    return discovery;
  });
  return discoveryPromise.catch((error: unknown) => {
    discoveryPromise = null;
    throw error;
  });
}

function toTokens(response: AuthSession.TokenResponse): OidcTokens {
  if (!response.accessToken) {
    throw new Error("Cuenta bgyato no devolvió un access token válido.");
  }
  return { accessToken: response.accessToken, refreshToken: response.refreshToken ?? null };
}

/** Verdadero si Cuenta bgyato rechazó el refresh token (vencido, revocado o ya usado). */
export function isRejectedRefresh(error: unknown): boolean {
  return error instanceof AuthSession.TokenError;
}

export async function authenticateWithOidc(): Promise<OidcTokens> {
  requireConfiguration();
  const redirectUri = getRedirectUri("oidc/callback");
  const discovery = await getDiscovery();

  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    responseType: AuthSession.ResponseType.Code,
    // offline_access: refresh token para no pedir login cada hora (rota en cada uso).
    scopes: ["openid", "profile", "email", "offline_access"],
    usePKCE: true,
  });
  const result = await request.promptAsync(discovery);
  if (result.type !== "success") {
    throw new Error(
      result.type === "cancel" || result.type === "dismiss"
        ? "Se canceló el inicio de sesión."
        : "No se pudo completar el inicio de sesión con Cuenta bgyato.",
    );
  }

  const code = result.params.code;
  const codeVerifier = request.codeVerifier;
  if (!code || !codeVerifier) {
    throw new Error("Cuenta bgyato no devolvió un código OIDC válido.");
  }

  const tokens = await AuthSession.exchangeCodeAsync(
    {
      clientId,
      code,
      redirectUri,
      extraParams: { code_verifier: codeVerifier },
    },
    discovery,
  );
  return toTokens(tokens);
}

/** Cambia el refresh token por tokens nuevos. El anterior queda usado: guarda siempre el nuevo. */
export async function refreshOidcTokens(refreshToken: string): Promise<OidcTokens> {
  requireConfiguration();
  const tokens = await AuthSession.refreshAsync({ clientId, refreshToken }, await getDiscovery());
  return toTokens(tokens);
}

/** Revoca el refresh token (y su familia) en Cuenta bgyato. */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  requireConfiguration();
  const discovery = await getDiscovery();
  if (!discovery.revocationEndpoint) return;
  await AuthSession.revokeAsync(
    { clientId, token: refreshToken, tokenTypeHint: "refresh_token" as AuthSession.TokenTypeHint },
    discovery,
  );
}

export async function endOidcSession(): Promise<void> {
  requireConfiguration();
  const postLogoutRedirectUri = getRedirectUri("oidc/logout");
  const logoutUrl = new URL(`${issuer}/oauth/logout`);
  logoutUrl.searchParams.set("client_id", clientId);
  logoutUrl.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
  await WebBrowser.openAuthSessionAsync(logoutUrl.toString(), postLogoutRedirectUri);
}
