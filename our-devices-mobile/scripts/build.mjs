#!/usr/bin/env node
/**
 * Genera un build de la app con EAS (en la nube de Expo) y, si se pide, lo instala por USB.
 *
 *   npm run build:android -- [perfil] [opciones]
 *
 * Perfiles (eas.json): development | preview (por defecto) | production
 * Opciones:
 *   --install       espera el build, descarga el APK a dist/ e instálalo con adb (no con production)
 *   --ios           compila para iOS en vez de Android (requiere cuenta de Apple Developer)
 *   --skip-checks   no corre typecheck ni lint antes
 *   --yes           no pide confirmación
 *   --dry-run       hace las revisiones y muestra qué compilaría, sin compilar
 *
 * La URL de la API sale de environments.json según el APP_ENV del perfil. El .env local no se
 * usa: EAS no lo sube (está en .gitignore) y aquí se ignora para mostrar la URL real del build.
 */
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const PROJECT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const IS_WINDOWS = process.platform === "win32";
const PACKAGE = "com.bgyato.ourdevicesmobile";

// ---- Utilidades ---------------------------------------------------------------------------

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function step(message) {
  console.log(`\n→ ${message}`);
}

/** Ejecuta un comando; en Windows npm/npx son .cmd y necesitan shell. */
function run(command, args, { capture = false, env = {}, allowFail = false } = {}) {
  const quoted = IS_WINDOWS ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args;
  const result = spawnSync(command, quoted, {
    cwd: PROJECT_DIR,
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    shell: IS_WINDOWS,
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) fail(`No se pudo ejecutar ${command}: ${result.error.message}`);
  if (result.status !== 0 && !allowFail) {
    fail(`${command} ${args.slice(0, 3).join(" ")}… terminó con código ${result.status}.`);
  }
  return result;
}

// El .env local apunta a tu PC: no debe influir en lo que se ve ni en lo que se compila.
const BUILD_ENV = { EXPO_NO_DOTENV: "1" };

/** eas-cli sin instalarlo globalmente; en Windows, con caché aparte (evita errores de permisos). */
function eas(args, options = {}) {
  const cache = IS_WINDOWS ? [`--cache=${join(tmpdir(), "ourdevices-eas-npm-cache")}`] : [];
  return run("npm", ["exec", "--yes", ...cache, "--package=eas-cli@latest", "--", "eas", ...args], {
    ...options,
    env: { ...BUILD_ENV, ...options.env },
  });
}

async function confirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`${question} (s/N) `)).trim().toLowerCase();
  rl.close();
  return answer === "s" || answer === "si" || answer === "sí";
}

// ---- Argumentos ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const known = new Set(["--install", "--ios", "--skip-checks", "--yes", "--dry-run"]);
for (const flag of flags) if (!known.has(flag)) fail(`Opción desconocida: ${flag}`);
const positional = args.filter((a) => !a.startsWith("--"));
if (positional.length > 1) fail(`Solo se acepta un perfil; recibí: ${positional.join(", ")}`);

const easConfig = JSON.parse(readFileSync(join(PROJECT_DIR, "eas.json"), "utf8"));
const profiles = Object.keys(easConfig.build ?? {});
const profile = positional[0] ?? "preview";
if (!profiles.includes(profile)) fail(`Perfil «${profile}» no existe en eas.json. Usa: ${profiles.join(", ")}.`);

const platform = flags.has("--ios") ? "ios" : "android";
const profileConfig = easConfig.build[profile];
const appEnv = profileConfig.env?.APP_ENV ?? "production";
const isBundle = platform === "android" && profileConfig.android?.buildType === "app-bundle";
const install = flags.has("--install");
if (install && platform !== "android") fail("--install solo funciona con Android.");
if (install && isBundle) fail(`El perfil «${profile}» genera un .aab para Google Play: no se instala por USB.`);

// ---- Revisiones ---------------------------------------------------------------------------

async function main() {
  console.log(`OurDevices móvil · build ${platform} · perfil ${profile} · ambiente ${appEnv}`);

  step("Leyendo la configuración que usará el build…");
  const config = run("npx", ["expo", "config", "--type", "public", "--json"], {
    capture: true,
    env: { ...BUILD_ENV, APP_ENV: appEnv },
  });
  const expo = JSON.parse(config.stdout);
  const apiUrl = expo.extra?.apiUrl;
  if (!apiUrl) fail("La app quedaría sin URL de API. Revisa environments.json y el APP_ENV del perfil.");
  if (/localhost|127\.0\.0\.1/.test(apiUrl)) {
    console.warn(`  ⚠ La API es ${apiUrl}: en el teléfono, localhost es el propio teléfono.`);
  }

  if (!flags.has("--skip-checks")) {
    step("Revisando tipos y lint…");
    run("npm", ["run", "--silent", "typecheck"]);
    run("npm", ["run", "--silent", "lint"]);
  }

  const status = run("git", ["status", "--porcelain", "--", ".", "../environments.json"], {
    capture: true,
    allowFail: true,
  });
  const pending = status.status === 0 ? status.stdout.trim() : "";

  const artifact = platform === "ios" ? "build de iOS" : isBundle ? "Android App Bundle (.aab)" : "APK";
  console.log(`
  App:       ${expo.name} ${expo.version} (${PACKAGE})
  Perfil:    ${profile} → ${artifact}${profileConfig.developmentClient ? " con cliente de desarrollo" : ""}
  API:       ${apiUrl}
  Instalar:  ${install ? "sí, por USB con adb" : "no (EAS mostrará el enlace y el QR)"}`);
  if (pending) {
    console.log("\n  Hay cambios sin commit; EAS los incluye igual en el build:");
    for (const line of pending.split("\n").slice(0, 8)) console.log(`    ${line}`);
  }

  if (flags.has("--dry-run")) {
    console.log("\n(--dry-run: no se compiló nada)");
    return;
  }

  if (install) checkAdb();

  step("Comprobando la sesión de EAS…");
  if (eas(["whoami"], { allowFail: true, capture: true }).status !== 0) {
    console.log("  No has iniciado sesión en EAS.");
    eas(["login"]);
  }

  if (!flags.has("--yes") && !(await confirm("\n¿Compilar en la nube de Expo con esta configuración?"))) {
    console.log("Cancelado.");
    return;
  }

  const buildArgs = ["build", "--platform", platform, "--profile", profile];
  if (!install) {
    step("Compilando en EAS… (tarda varios minutos; el enlace aparece al terminar)");
    eas(buildArgs);
    return;
  }

  step("Compilando en EAS y esperando el APK… (tarda varios minutos)");
  // --json requiere modo no interactivo: el primer build, que crea la clave de firma, hazlo sin --install.
  const result = eas([...buildArgs, "--wait", "--json", "--non-interactive"], { capture: true });
  const builds = JSON.parse(result.stdout);
  const url = builds[0]?.artifacts?.buildUrl ?? builds[0]?.artifacts?.applicationArchiveUrl;
  if (!url) fail("EAS no devolvió el enlace del APK. Búscalo con: npx eas-cli build:list");
  await installApk(url);
}

function checkAdb() {
  const devices = spawnSync("adb", ["devices"], { encoding: "utf8", shell: IS_WINDOWS });
  if (devices.error || devices.status !== 0) {
    fail("No encontré adb. Instala Android platform-tools o quita --install.");
  }
  // Líneas «<serie>\tdevice»; «unauthorized» u «offline» no sirven para instalar.
  const ready = devices.stdout.split("\n").slice(1).filter((line) => /\tdevice\s*$/.test(line));
  if (ready.length === 0) {
    fail(
      "No hay un teléfono listo por USB (adb devices). Activa la depuración USB y acepta el aviso " +
        "de «Permitir depuración» en el teléfono.",
    );
  }
  if (ready.length > 1) fail("Hay varios teléfonos conectados: deja solo uno para instalar.");
}

async function installApk(url) {
  const distDir = join(PROJECT_DIR, "dist");
  if (!existsSync(distDir)) mkdirSync(distDir);
  const file = join(distDir, `ourdevices-${profile}.apk`);
  step(`Descargando el APK a ${file}…`);
  const response = await fetch(url);
  if (!response.ok || !response.body) fail(`No se pudo descargar el APK (HTTP ${response.status}).`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(file));

  step("Instalando en el teléfono…");
  const result = spawnSync("adb", ["install", "-r", file], { encoding: "utf8", shell: IS_WINDOWS });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status === 0 && /Success/.test(output)) {
    console.log("\n✓ Instalado. Abre OurDevices en el teléfono.");
    return;
  }
  if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(output)) {
    fail(
      "La app instalada tiene otra firma (por ejemplo, development en vez de preview).\n" +
        `  Desinstálala con «adb uninstall ${PACKAGE}» (borra solo los datos locales) y vuelve a instalar:\n` +
        `  adb install -r "${file}"`,
    );
  }
  fail(`adb install falló:\n${output.trim()}`);
}

main().catch((error) => fail(error.message));
