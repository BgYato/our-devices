package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.DeviceConnectionLogEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Date;
import java.util.List;
import java.util.Optional;

@Repository
public interface IDeviceConnectionLogRepository extends JpaRepository<DeviceConnectionLogEntity, String> {
    List<DeviceConnectionLogEntity> findByDevice_IdOrderByConnectionTimeDesc(String deviceId);

    /** La sesión abierta del dispositivo (sin hora de desconexión), si la hay. */
    Optional<DeviceConnectionLogEntity> findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc(
            String deviceId);

    /** Sesiones que se solapan con el período: las que siguen abiertas o terminaron después de `from`. */
    @Query("select l from DeviceConnectionLogEntity l where l.device.id = :deviceId "
            + "and (l.disconnectionTime is null or l.disconnectionTime >= :from) order by l.connectionTime asc")
    List<DeviceConnectionLogEntity> findOverlapping(@Param("deviceId") String deviceId, @Param("from") Date from);

    @Modifying
    @Query("delete from DeviceConnectionLogEntity l where l.disconnectionTime is not null and l.disconnectionTime < :before")
    int deleteEndedBefore(@Param("before") Date before);
}
