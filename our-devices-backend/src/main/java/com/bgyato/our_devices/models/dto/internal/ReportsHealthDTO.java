package com.bgyato.our_devices.models.dto.internal;

import java.time.Instant;

/**
 * UP: algún dispositivo reportó dentro del margen. STALE: nadie reporta (503).
 * NO_DEVICES: aún no hay dispositivos; no se considera caída.
 */
public record ReportsHealthDTO(String status, Instant lastReportAt, Long silenceMinutes, long maxSilenceMinutes) {
}
