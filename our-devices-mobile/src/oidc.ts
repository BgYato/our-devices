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

export async function authenticateWithOidc(): Promise<string> {
  if (!issuer || !clientId) {
    throw new Error("Falta configurar Cuenta bgyato para la app móvil.");
  }
  const redirectUri = getRedirectUri("oidc/callback");

  const discovery = await AuthSession.fetchDiscoveryAsync(issuer);
  if (discovery.discoveryDocument?.issuer?.replace(/\/+$/, "") !== issuer) {
    throw new Error("El issuer OIDC no coincide con la configuración de la app.");
  }

  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    responseType: AuthSession.ResponseType.Code,
    scopes: ["openid", "profile", "email"],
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
  if (!tokens.accessToken) {
    throw new Error("Cuenta bgyato no devolvió un access token válido.");
  }
  return tokens.accessToken;
}

export async function endOidcSession(): Promise<void> {
  if (!issuer || !clientId) {
    throw new Error("Falta configurar Cuenta bgyato para la app móvil.");
  }
  const postLogoutRedirectUri = getRedirectUri("oidc/logout");
  const logoutUrl = new URL(`${issuer}/oauth/logout`);
  logoutUrl.searchParams.set("client_id", clientId);
  logoutUrl.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
  await WebBrowser.openAuthSessionAsync(logoutUrl.toString(), postLogoutRedirectUri);
}
