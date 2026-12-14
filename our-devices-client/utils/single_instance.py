"""Evita abrir la app dos veces: la segunda instancia solo pide a la primera que se muestre."""

from PyQt6.QtCore import QObject, pyqtSignal
from PyQt6.QtNetwork import QLocalServer, QLocalSocket

_SERVER_NAME = "OurDevicesClient-single-instance"


class SingleInstance(QObject):
    activation_requested = pyqtSignal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self._server: QLocalServer | None = None

    def acquire(self) -> bool:
        """True si esta es la única instancia. Si ya hay otra, la activa y devuelve False."""
        socket = QLocalSocket()
        socket.connectToServer(_SERVER_NAME)
        if socket.waitForConnected(500):
            socket.write(b"show")
            socket.flush()
            socket.waitForBytesWritten(500)
            socket.disconnectFromServer()
            return False

        # Un servidor huérfano (cierre inesperado) impediría escuchar.
        QLocalServer.removeServer(_SERVER_NAME)
        self._server = QLocalServer(self)
        self._server.newConnection.connect(self._on_connection)
        return self._server.listen(_SERVER_NAME)

    def _on_connection(self):
        while self._server and self._server.hasPendingConnections():
            connection = self._server.nextPendingConnection()
            connection.disconnected.connect(connection.deleteLater)
            self.activation_requested.emit()
