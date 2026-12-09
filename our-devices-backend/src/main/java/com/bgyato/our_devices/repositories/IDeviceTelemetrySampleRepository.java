package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.DeviceTelemetrySampleEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;

@Repository
public interface IDeviceTelemetrySampleRepository extends JpaRepository<DeviceTelemetrySampleEntity, Long> {

    List<DeviceTelemetrySampleEntity> findByDevice_IdAndCapturedAtGreaterThanEqualOrderByCapturedAtAsc(
            String deviceId, Instant from);

    @Modifying
    @Query("delete from DeviceTelemetrySampleEntity s where s.capturedAt < :before")
    int deleteCapturedBefore(@Param("before") Instant before);
}
