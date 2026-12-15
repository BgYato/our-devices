# Versiones del cliente de escritorio

El nginx de la web sirve esta carpeta en `/downloads/client/`. Los clientes instalados leen
`latest.json` al iniciar y cada 6 horas, y se actualizan solos.

Para publicar una versión:

1. Sube `APP_VERSION` en `our-devices-client/version.py`.
2. En el equipo de compilación, con el entorno virtual activo: `python build.py --notes "Qué cambió"`.
3. Copia el contenido de `our-devices-client/dist/releases/` (el `.zip` y `latest.json`) aquí.

No hace falta reiniciar nada. Comprueba con `https://<tu-dominio>/downloads/client/latest.json`.
Si compilas la misma versión en Windows y en Linux, copia también el segundo `.zip` y el
`latest.json` más reciente (reúne los dos).
