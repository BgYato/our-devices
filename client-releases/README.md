# Versiones del cliente de escritorio

El nginx de la web sirve esta carpeta en `/downloads/client/`. Los clientes instalados leen
`latest.json` al iniciar y cada 6 horas, y se actualizan solos.

Para publicar una versión:

1. Sube `APP_VERSION` en `our-devices-client/version.py`.
2. Si el servidor Docker corre en el mismo equipo donde compilas: opción **8** de `admin.ps1` y responde
   «s» a publicar, o `python build.py --publish --notes "Qué cambió"` con el entorno virtual activo.
   Si no, `python build.py` y copia aquí el contenido de `our-devices-client/dist/releases/`.

No hace falta reiniciar nada. Comprueba con `https://<tu-dominio>/downloads/client/latest.json`.
Si compilas la misma versión en Windows y en Linux, copia también el segundo `.zip` y el
`latest.json` más reciente (reúne los dos).
