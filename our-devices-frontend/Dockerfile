FROM node:22-alpine AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=
ARG VITE_OIDC_ISSUER=https://auth.bgyato.com
ARG VITE_OIDC_CLIENT_ID=our-devices-521d4b
ARG VITE_REMOTE_ACCESS_URL=
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_OIDC_ISSUER=${VITE_OIDC_ISSUER}
ENV VITE_OIDC_CLIENT_ID=${VITE_OIDC_CLIENT_ID}
ENV VITE_REMOTE_ACCESS_URL=${VITE_REMOTE_ACCESS_URL}
RUN npm run build

FROM nginx:1.27-alpine
ARG VITE_OIDC_ISSUER=https://auth.bgyato.com
ARG VITE_REMOTE_ACCESS_URL=
COPY nginx.conf /etc/nginx/conf.d/default.conf
# La CSP (connect-src) debe permitir el origen de Cuenta bgyato, o el login OIDC queda bloqueado.
# frame-src: el escritorio remoto (MeshCentral) se muestra en un iframe; sin VITE_REMOTE_ACCESS_URL, ningún iframe.
# También Cuenta bgyato: el iframe pasa por su /oauth/authorize al iniciar sesión, y la CSP revisa cada redirección.
RUN origin="$(printf '%s' "$VITE_OIDC_ISSUER" | sed -E 's#^(https?://[^/]+).*#\1#')" \
    && case "$origin" in http://*|https://*) ;; *) echo "VITE_OIDC_ISSUER no es una URL http(s): $VITE_OIDC_ISSUER" >&2; exit 1 ;; esac \
    && sed -i "s#__OIDC_ORIGIN__#${origin}#" /etc/nginx/conf.d/default.conf \
    && ! grep -q __OIDC_ORIGIN__ /etc/nginx/conf.d/default.conf \
    && remote="$(printf '%s' "$VITE_REMOTE_ACCESS_URL" | sed -E 's#^(https://[^/]+).*#\1#')" \
    && case "$remote" in "") remote="'none'" ;; https://*) remote="$remote $origin" ;; *) echo "VITE_REMOTE_ACCESS_URL debe ser https: $VITE_REMOTE_ACCESS_URL" >&2; exit 1 ;; esac \
    && sed -i "s#__REMOTE_ORIGIN__#${remote}#" /etc/nginx/conf.d/default.conf \
    && ! grep -q __REMOTE_ORIGIN__ /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
