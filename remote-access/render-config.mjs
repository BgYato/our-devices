// Genera meshcentral-data/config.json desde config.template.json y las variables de entorno.
// Corre en cada arranque del contenedor, antes del entrypoint oficial de MeshCentral.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TEMPLATE = '/opt/meshcentral/config.template.json';
const TARGET = process.env.CONFIG_FILE || '/opt/meshcentral/meshcentral-data/config.json';
const REQUIRED = ['MESHCENTRAL_HOSTNAME', 'MESHCENTRAL_OIDC_ISSUER', 'MESHCENTRAL_OIDC_CLIENT_ID', 'MESHCENTRAL_OIDC_CLIENT_SECRET'];

const env = (name) => (process.env[name] ?? '').trim();
const missing = REQUIRED.filter((name) => !env(name));
if (missing.length) {
  console.error(`[render-config] Faltan variables: ${missing.join(', ')}. Revisa el .env de Our Devices.`);
  process.exit(1);
}
if (!/^[a-z0-9.-]+$/i.test(env('MESHCENTRAL_HOSTNAME'))) {
  console.error('[render-config] MESHCENTRAL_HOSTNAME debe ser solo el dominio, p. ej. remote.bgyato.com (sin https:// ni barras).');
  process.exit(1);
}

const values = {
  MESHCENTRAL_HOSTNAME: env('MESHCENTRAL_HOSTNAME'),
  MESHCENTRAL_OIDC_ISSUER: env('MESHCENTRAL_OIDC_ISSUER').replace(/\/+$/, ''),
  MESHCENTRAL_OIDC_CLIENT_ID: env('MESHCENTRAL_OIDC_CLIENT_ID'),
  MESHCENTRAL_OIDC_CLIENT_SECRET: env('MESHCENTRAL_OIDC_CLIENT_SECRET'),
  MESHCENTRAL_SESSION_KEY: env('MESHCENTRAL_SESSION_KEY'),
  MESHCENTRAL_PASSWORD_LOGIN: env('MESHCENTRAL_PASSWORD_LOGIN').toLowerCase(),
};

// Reemplaza "${VAR}" dentro de los strings del JSON (ya parseado: no hay que escapar nada).
function fill(node) {
  if (typeof node === 'string') return node.replace(/\$\{([A-Z_]+)\}/g, (_, name) => values[name] ?? '');
  if (Array.isArray(node)) return node.map(fill);
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fill(v)]));
  return node;
}

const config = fill(JSON.parse(fs.readFileSync(TEMPLATE, 'utf8')));

// Sin clave fija, MeshCentral genera una nueva en cada arranque y cierra todas las sesiones.
if (!values.MESHCENTRAL_SESSION_KEY) delete config.settings.sessionKey;
// Orígenes que pueden mostrar MeshCentral en un iframe (Our Devices). Vacío = nadie (X-Frame-Options sameorigin).
const frameOrigins = env('MESHCENTRAL_FRAME_ORIGINS').split(/[\s,]+/).filter(Boolean);
for (const origin of frameOrigins) {
  if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) {
    console.error(`[render-config] MESHCENTRAL_FRAME_ORIGINS: "${origin}" no es un origen (p. ej. https://ourdevices.bgyato.com, sin barra final).`);
    process.exit(1);
  }
}
if (frameOrigins.length) config.domains[''].allowedFramingOrigins = frameOrigins;
else delete config.domains[''].allowedFramingOrigins;
// Script propio de Our Devices (conecta el escritorio al abrirlo en el iframe), con su huella en la URL para
// que el navegador no use una versión en caché. El archivo lo copia el ENTRYPOINT a meshcentral-web.
const CONNECT_SCRIPT = '/opt/meshcentral/ourdevices-web/public/scripts/ourdevices-connect.js';
if (fs.existsSync(CONNECT_SCRIPT)) {
  const version = crypto.createHash('sha256').update(fs.readFileSync(CONNECT_SCRIPT)).digest('hex').slice(0, 12);
  config.domains[''].customFiles = { ourdevices: { scope: ['all'], js: [`ourdevices-connect.js?v=${version}`] } };
}
// Login con usuario y contraseña de MeshCentral: oculto salvo MESHCENTRAL_PASSWORD_LOGIN=true (emergencias).
config.domains[''].showPasswordLogin = values.MESHCENTRAL_PASSWORD_LOGIN === 'true';

fs.mkdirSync(path.dirname(TARGET), { recursive: true });
fs.writeFileSync(TARGET, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
console.log(`[render-config] Configuración escrita en ${TARGET} para https://${values.MESHCENTRAL_HOSTNAME}`);
