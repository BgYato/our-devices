package com.bgyato.our_devices.models.entities;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/**
 * Muestra del historial de métricas: se guarda una cada pocos minutos (no en cada heartbeat)
 * y se borra pasado el período de retención.
 */
@Entity
@Table(name = "device_telemetry_samples",
        indexes = @Index(name = "idx_samples_device_time", columnList = "device_id, captured_at"))
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DeviceTelemetrySampleEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "device_id", nullable = false)
    private DeviceEntity device;

    @Column(name = "captured_at", nullable = false)
    private Instant capturedAt;

    private Integer batteryLevel;
    private Boolean batteryCharging;
    /** null en los reportes de segundo plano del móvil, que no miden CPU ni memoria. */
    private Double cpuUsagePercent;
    private Double memoryUsagePercent;
    private Long freeStorageMB;

    @Column(name = "is_background", columnDefinition = "BOOLEAN DEFAULT FALSE")
    private boolean background;
}
