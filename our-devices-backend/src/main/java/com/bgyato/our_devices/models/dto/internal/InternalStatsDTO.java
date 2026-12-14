package com.bgyato.our_devices.models.dto.internal;

import java.time.Instant;
import java.util.Map;

/**
 * Resumen agregado para el panel de servicios: solo conteos, sin nombres, correos ni ubicaciones.
 */
public record InternalStatsDTO(
        Instant generatedAt,
        long users,
        Devices devices,
        Instant lastReportAt
) {
    public record Devices(
            long total,
            /** Reportando ahora con la app abierta (ventana de 90 s). */
            long online,
            /** Móviles reportando en segundo plano (ventana de 45 min). */
            long background,
            long offline,
            long reportedLastHour,
            long reportedLast24h,
            /** Batería por debajo del umbral y sin cargar, con telemetría de las últimas 24 h. */
            long lowBattery,
            Map<String, Long> byType
    ) {
    }
}
