"""Ejecuta llamadas de red fuera del hilo de la interfaz y entrega el resultado en él."""

import logging
import threading
from typing import Any, Callable

from PyQt6.QtCore import QObject, pyqtSignal

logger = logging.getLogger(__name__)


class _Relay(QObject):
    finished = pyqtSignal(object, object)  # callback, argumento

    def __init__(self):
        super().__init__()
        self.finished.connect(self._deliver)

    @staticmethod
    def _deliver(callback, argument):
        if callback is None:
            return
        try:
            callback(argument)
        except RuntimeError as error:
            # La ventana que pidió la tarea ya se cerró y Qt destruyó sus widgets.
            if "has been deleted" not in str(error):
                raise
            logger.debug("Resultado descartado: %s", error)


_relay: _Relay | None = None


def run_in_background(
    task: Callable[[], Any],
    on_success: Callable[[Any], None] | None = None,
    on_error: Callable[[Exception], None] | None = None,
) -> None:
    """
    Corre `task` en un hilo daemon (no retrasa el cierre de la app). Las devoluciones de llamada
    se ejecutan en el hilo de la interfaz. Llamar siempre desde el hilo de la interfaz.
    """
    global _relay
    if _relay is None:
        _relay = _Relay()
    relay = _relay

    def target():
        try:
            result = task()
        except Exception as error:  # noqa: BLE001 - se entrega a on_error
            if on_error is None:
                logger.exception("Falló una tarea en segundo plano.")
            relay.finished.emit(on_error, error)
            return
        relay.finished.emit(on_success, result)

    threading.Thread(target=target, daemon=True).start()
