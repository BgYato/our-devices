package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.DeviceLocationPointEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface IDeviceLocationPointRepository extends JpaRepository<DeviceLocationPointEntity, Long> {

    Optional<DeviceLocationPointEntity> findFirstByDevice_IdOrderByCapturedAtDesc(String deviceId);

    List<DeviceLocationPointEntity> findByDevice_IdAndCapturedAtGreaterThanEqualAndCapturedAtLessThanOrderByCapturedAtAsc(
            String deviceId, Instant from, Instant to);

    @Modifying
    @Query("delete from DeviceLocationPointEntity p where p.capturedAt < :before")
    int deleteCapturedBefore(@Param("before") Instant before);

    @Modifying
    @Query("delete from DeviceLocationPointEntity p where p.device.id = :deviceId")
    int deleteByDeviceId(@Param("deviceId") String deviceId);
}
