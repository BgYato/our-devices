package com.bgyato.our_devices.models.dto.device;

import java.time.Instant;
import java.util.List;

/** Historial de un dispositivo en un período: muestras de métricas y sesiones de conexión. */
public record DeviceHistoryResponseDTO(
        Instant from,
        Instant to,
        List<Sample> samples,
        List<Session> sessions) {

    public record Sample(
            Instant capturedAt,
            Integer batteryLevel,
            Boolean batteryCharging,
            Double cpuUsagePercent,
            Double memoryUsagePercent,
            Long freeStorageMB,
            boolean background) {
    }

    /**
     * Período en que el dispositivo estuvo activo. `end` es null si sigue activo.
     * `endReason`: "disconnected" (avisó al cerrar) o "timeout" (dejó de enviar señales).
     */
    public record Session(
            Instant start,
            Instant end,
            String endReason,
            String connectionType) {
    }
}
