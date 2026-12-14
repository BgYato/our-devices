FROM node:22-alpine AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=
ARG VITE_OIDC_ISSUER=https://auth.bgyato.com
ARG VITE_OIDC_CLIENT_ID=our-devices-521d4b
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_OIDC_ISSUER=${VITE_OIDC_ISSUER}
ENV VITE_OIDC_CLIENT_ID=${VITE_OIDC_CLIENT_ID}
RUN npm run build

FROM nginx:1.27-alpine
ARG VITE_OIDC_ISSUER=https://auth.bgyato.com
COPY nginx.conf /etc/nginx/conf.d/default.conf
# La CSP (connect-src) debe permitir el origen de Cuenta bgyato, o el login OIDC queda bloqueado.
RUN origin="$(printf '%s' "$VITE_OIDC_ISSUER" | sed -E 's#^(https?://[^/]+).*#\1#')" \
    && case "$origin" in http://*|https://*) ;; *) echo "VITE_OIDC_ISSUER no es una URL http(s): $VITE_OIDC_ISSUER" >&2; exit 1 ;; esac \
    && sed -i "s#__OIDC_ORIGIN__#${origin}#" /etc/nginx/conf.d/default.conf \
    && ! grep -q __OIDC_ORIGIN__ /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
