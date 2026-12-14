package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.DeviceEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Collection;
import java.util.Date;
import java.util.List;
import java.util.Optional;

@Repository
public interface IDeviceRepository extends JpaRepository<DeviceEntity, String> {

    // Todos los dispositivos de un usuario
    List<DeviceEntity> findAllByUserIdAndIsDeletedFalse(String userId);

    // Buscar por nombre dentro de un usuario
    Optional<DeviceEntity> findByNameAndUserIdAndIsDeletedFalse(String name, String userId);

    // Verificar si un dispositivo ya existe para un usuario
    boolean existsByNameAndUserIdAndIsDeletedFalse(String name, String userId);

    Optional<DeviceEntity> findByIdAndIsDeletedFalse(String id);
    List<DeviceEntity> findByUserIdAndIsDeletedFalse(String userId);
    Optional<DeviceEntity> findByUser_IdAndNameIgnoreCaseAndIsDeletedFalse(String userId, String name);

    @Query("select d from DeviceEntity d join fetch d.user where d.agentTokenHash = :hash and d.isDeleted = false")
    Optional<DeviceEntity> findActiveByAgentTokenHash(@Param("hash") String hash);

    // ---- Estadísticas agregadas para el panel de servicios (sin datos personales) ----

    long countByIsDeletedFalse();

    @Query("select count(d) from DeviceEntity d where d.isDeleted = false and d.lastSeen >= :since")
    long countReportedSince(@Param("since") Date since);

    @Query("select max(d.lastSeen) from DeviceEntity d where d.isDeleted = false")
    Optional<Date> findLatestLastSeen();

    /** [isOnline, isBackground, lastSeen] de los equipos que reportaron desde {@code since}. */
    @Query("select d.isOnline, d.isBackground, d.lastSeen from DeviceEntity d where d.isDeleted = false and d.lastSeen >= :since")
    List<Object[]> findPresenceSince(@Param("since") Date since);

    /** [nombre del tipo o null, cantidad] */
    @Query("select t.name, count(d) from DeviceEntity d left join d.deviceType t where d.isDeleted = false group by t.name")
    List<Object[]> countByType();


    @Modifying
    @Transactional
    @Query("update DeviceEntity d set d.offlineAlertSentAt = :sentAt where d.id in :ids")
    int markOfflineAlertSent(@Param("ids") Collection<String> ids, @Param("sentAt") Instant sentAt);

    @Modifying
    @Transactional
    @Query("update DeviceEntity d set d.lowBatteryAlertSentAt = :sentAt where d.id in :ids")
    int markLowBatteryAlertSent(@Param("ids") Collection<String> ids, @Param("sentAt") Instant sentAt);
}
