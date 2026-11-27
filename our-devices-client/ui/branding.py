"""Icono "OD" de la marca, el mismo de la web y la app móvil."""

from PyQt6.QtCore import QRectF, Qt
from PyQt6.QtGui import QBrush, QColor, QFont, QIcon, QLinearGradient, QPainter, QPixmap

STATE_COLORS = {
    "syncing": "#34d399",
    "error": "#f59e0b",
    "unlinked": "#f87171",
    "stopped": "#94a3b8",
    "paused": "#94a3b8",
    "starting": "#60a5fa",
}


def brand_pixmap(size: int = 64, state: str | None = None) -> QPixmap:
    pixmap = QPixmap(size, size)
    pixmap.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setRenderHint(QPainter.RenderHint.TextAntialiasing)

    gradient = QLinearGradient(0, 0, size, size)
    gradient.setColorAt(0, QColor("#60a5fa"))
    gradient.setColorAt(1, QColor("#06b6d4"))
    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(QBrush(gradient))
    radius = size * 0.22
    painter.drawRoundedRect(QRectF(0, 0, size, size), radius, radius)

    font = QFont("Segoe UI")
    font.setPixelSize(int(size * 0.4))
    font.setWeight(QFont.Weight.Black)
    painter.setFont(font)
    painter.setPen(QColor("#020617"))
    painter.drawText(QRectF(0, 0, size, size), Qt.AlignmentFlag.AlignCenter, "OD")

    # Punto de estado (solo bandeja): verde sincronizando, ámbar error, rojo desvinculado.
    if state in STATE_COLORS:
        dot = size * 0.34
        painter.setBrush(QColor(STATE_COLORS[state]))
        painter.setPen(QColor("#020617"))
        painter.drawEllipse(QRectF(size - dot - 1, size - dot - 1, dot, dot))

    painter.end()
    return pixmap


def brand_icon(state: str | None = None) -> QIcon:
    icon = QIcon()
    for size in (16, 24, 32, 48, 64, 128):
        icon.addPixmap(brand_pixmap(size, state))
    return icon
