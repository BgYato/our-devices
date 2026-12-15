# MeshCentral para el acceso remoto de Our Devices.
# La versión va fija: al subirla, revisa las notas de MeshCentral y prueba el inicio de sesión.
FROM ghcr.io/ylianst/meshcentral:1.3.2

# config.json se genera en cada arranque desde la plantilla y las variables de entorno
# (los secretos no quedan en la imagen ni en el repositorio).
COPY config.template.json /opt/meshcentral/config.template.json
COPY render-config.mjs /opt/meshcentral/render-config.mjs
COPY service-account.sh /opt/meshcentral/service-account.sh
RUN sed -i 's/\r$//' /opt/meshcentral/service-account.sh
# Archivos web propios: MeshCentral los sirve antes que los suyos (scripts/custom.js conecta el escritorio
# al abrirlo desde Our Devices). meshcentral-web es un VOLUME de la imagen base: si se copiaran ahí, el
# volumen del primer despliegue taparía las versiones nuevas. Se copian en cada arranque (ENTRYPOINT).
COPY web/ /opt/meshcentral/ourdevices-web/

# Módulos del login OIDC: MeshCentral los instala al arrancar si faltan; aquí quedan en la imagen
# para no depender de npm en cada arranque (versiones que pide MeshCentral 1.3.2).
RUN cd /opt/meshcentral/meshcentral && npm install --no-save --no-audit --no-fund \
      passport@0.7.0 connect-flash@0.1.1 openid-client@5.7.1

# NODE_OPTIONS: en redes lentas Node abandona la conexión IPv4/IPv6 a los 250 ms y el descubrimiento
# OIDC (https://auth.bgyato.com) falla; se le da más margen y se prefiere IPv4.
ENV DYNAMIC_CONFIG=false \
    CONFIG_FILE=/opt/meshcentral/meshcentral-data/config.json \
    NODE_OPTIONS="--dns-result-order=ipv4first --network-family-autoselection-attempt-timeout=2000"

ENTRYPOINT ["/bin/bash", "-c", "node /opt/meshcentral/render-config.mjs && mkdir -p /opt/meshcentral/meshcentral-web && cp -a /opt/meshcentral/ourdevices-web/. /opt/meshcentral/meshcentral-web/ && /bin/bash /opt/meshcentral/service-account.sh && exec /bin/bash /opt/meshcentral/entrypoint.sh"]
