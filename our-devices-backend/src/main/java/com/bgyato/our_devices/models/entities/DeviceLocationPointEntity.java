package com.bgyato.our_devices.models.entities;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/**
 * Punto del recorrido de un dispositivo. Se guarda al moverse o cada pocos minutos (no en cada
 * heartbeat), solo mientras comparte su ubicación, y se borra pasado el período de retención.
 */
@Entity
@Table(name = "device_location_points",
        indexes = @Index(name = "idx_location_points_device_time", columnList = "device_id, captured_at"))
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DeviceLocationPointEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "device_id", nullable = false)
    private DeviceEntity device;

    @Column(name = "captured_at", nullable = false)
    private Instant capturedAt;

    @Column(nullable = false)
    private Double latitude;

    @Column(nullable = false)
    private Double longitude;

    private Double accuracyMeters;

    /** Reportado con la app en segundo plano. */
    private boolean background;
}
