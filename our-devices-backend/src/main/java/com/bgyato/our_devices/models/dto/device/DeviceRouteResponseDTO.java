package com.bgyato.our_devices.models.dto.device;

import java.time.Instant;
import java.util.List;

/** Recorrido de un dispositivo entre from y to, en orden cronológico. */
public record DeviceRouteResponseDTO(Instant from, Instant to, int retentionDays, List<Point> points) {

    public record Point(Instant capturedAt, double latitude, double longitude, Double accuracyMeters,
                        boolean background) {
    }
}
