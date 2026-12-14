import { UserManager, WebStorageStateStore } from "oidc-client-ts";

const issuer = import.meta.env.VITE_OIDC_ISSUER;
const clientId = import.meta.env.VITE_OIDC_CLIENT_ID;

export const oidcConfigured = Boolean(issuer && clientId);

export const userManager = new UserManager({
  authority: issuer || "http://localhost:5174",
  client_id: clientId || "our-devices",
  redirect_uri: `${window.location.origin}/oidc/callback`,
  post_logout_redirect_uri: `${window.location.origin}/login`,
  response_type: "code",
  // offline_access: Cuenta bgyato entrega un refresh token y la sesión se renueva sola
  // (cada renovación rota el refresh token) en vez de pedir login al vencer el access token.
  scope: "openid profile email offline_access",
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  loadUserInfo: false,
  automaticSilentRenew: true,
  revokeTokenTypes: ["refresh_token"],
  revokeTokensOnSignout: true,
});

let renewing = null;

/**
 * Usuario con un access token vigente: si venció y hay refresh token, lo renueva una sola vez
 * aunque varias peticiones lo pidan a la vez. Devuelve null si no hay sesión que recuperar.
 */
export async function getActiveUser() {
  const user = await userManager.getUser();
  if (user && !user.expired && user.access_token) return user;
  if (!user?.refresh_token) return null;
  renewing ??= userManager
    .signinSilent()
    .catch(() => null)
    .finally(() => {
      renewing = null;
    });
  return renewing;
}
// ---- Inicio de sesión ----
// Al abrir la web sin sesión se intenta primero un inicio silencioso (prompt=none): si Cuenta bgyato ya
// tiene sesión, devuelve el código al instante y se entra sin pulsar nada; si no, vuelve con
// login_required y se muestra el botón. Tras cerrar sesión no se intenta (el usuario quiere salir).

const SIGNED_OUT_KEY = "od:signed-out";
const SILENT_AT_KEY = "od:silent-at";
// Si el backend rechazara el token una y otra vez, el inicio silencioso no se repite en bucle.
const SILENT_RETRY_MS = 30_000;

export const markSignedOut = () => sessionStorage.setItem(SIGNED_OUT_KEY, "1");

/** ¿Se intenta entrar sin pulsar nada? No tras cerrar sesión, ni si se acaba de intentar. */
export const canTrySilent = () =>
  sessionStorage.getItem(SIGNED_OUT_KEY) !== "1" &&
  Date.now() - Number(sessionStorage.getItem(SILENT_AT_KEY) || 0) > SILENT_RETRY_MS;

/** Solo rutas internas: evita redirecciones abiertas con el returnTo del state. */
export const safeReturnTo = (path) =>
  typeof path === "string" && path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/login")
    ? path
    : "/dashboard";

export function signIn({ silent = false, returnTo } = {}) {
  if (silent) sessionStorage.setItem(SILENT_AT_KEY, String(Date.now()));
  else sessionStorage.removeItem(SIGNED_OUT_KEY);
  return userManager.signinRedirect({
    ...(silent ? { prompt: "none" } : {}),
    state: { returnTo: safeReturnTo(returnTo) },
  });
}

/** Errores con los que Cuenta bgyato responde a un inicio silencioso cuando hace falta el botón. */
export const NEEDS_INTERACTION = ["login_required", "interaction_required", "consent_required", "account_selection_required"];
