package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.DeviceTelemetryEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Optional;

public interface IDeviceTelemetryRepository extends JpaRepository<DeviceTelemetryEntity, String> {
    Optional<DeviceTelemetryEntity> findByDevice_Id(String deviceId);

    /** Equipos con telemetría reciente, batería por debajo del umbral y sin cargar. */
    @Query("select count(t) from DeviceTelemetryEntity t where t.device.isDeleted = false"
            + " and t.capturedAt >= :since and t.batteryLevel < :threshold"
            + " and (t.batteryCharging is null or t.batteryCharging = false)")
    long countLowBatterySince(@Param("since") Instant since, @Param("threshold") int threshold);
}
