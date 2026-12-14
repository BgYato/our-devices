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