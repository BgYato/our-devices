package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.dto.device.DeviceHeartbeatDTO;
import com.bgyato.our_devices.models.dto.device.DeviceHistoryResponseDTO;
import com.bgyato.our_devices.models.entities.DeviceConnectionLogEntity;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetryEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetrySampleEntity;
import com.bgyato.our_devices.repositories.IDeviceConnectionLogRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IDeviceTelemetrySampleRepository;
import jakarta.transaction.Transactional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.List;

/**
 * Historial de cada dispositivo:
 * <ul>
 *   <li>Muestras de métricas, como máximo una cada {@link #SAMPLE_INTERVAL}.</li>
 *   <li>Sesiones de conexión (reutiliza {@code device_connection_logs}): se abre una al recibir
 *   señales de un dispositivo que estaba desconectado y se cierra al avisar la desconexión o,
 *   si deja de reportar, a la hora de su última señal.</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DeviceHistoryService {

    static final Duration SAMPLE_INTERVAL = Duration.ofMinutes(5);
    static final Duration SAMPLE_RETENTION = Duration.ofDays(30);
    static final Duration SESSION_RETENTION = Duration.ofDays(90);
    static final int MAX_HOURS = (int) SAMPLE_RETENTION.toHours();
    static final String END_DISCONNECTED = "disconnected";
    static final String END_TIMEOUT = "timeout";

    private final IDeviceTelemetrySampleRepository sampleRepository;
    private final IDeviceConnectionLogRepository sessionRepository;
    private final IDeviceRepository deviceRepository;

    /**
     * Se llama en cada heartbeat, con el estado que tenía el dispositivo antes de recibirlo.
     */
    public void recordHeartbeat(DeviceEntity device, String previousStatus, Instant previousLastSeen,
                                DeviceHeartbeatDTO heartbeat, DeviceTelemetryEntity telemetry, Instant now) {
        var openSession = sessionRepository
                .findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc(device.getId());
        boolean wasOffline = DeviceServiceImpl.STATUS_OFFLINE.equals(previousStatus);
        if (wasOffline && openSession.isPresent()) {
            // Dejó de reportar sin avisar: la sesión terminó con su última señal.
            close(openSession.get(), previousLastSeen != null ? previousLastSeen : now, END_TIMEOUT);
        }
        if (wasOffline || openSession.isEmpty()) {
            sessionRepository.save(DeviceConnectionLogEntity.builder()
                    .device(device)
                    .ipAddress(device.getIpAddress())
                    .connectionType(telemetry.getNetworkType())
                    .wasSuccessful(true)
                    .build());
        }

        if (telemetry.getLastSampleAt() == null
                || !telemetry.getLastSampleAt().isAfter(now.minus(SAMPLE_INTERVAL))) {
            sampleRepository.save(DeviceTelemetrySampleEntity.builder()
                    .device(device)
                    .capturedAt(now)
                    .batteryLevel(telemetry.getBatteryLevel())
                    .batteryCharging(telemetry.getBatteryCharging())
                    // De este reporte, no de lo guardado: en segundo plano no se miden.
                    .cpuUsagePercent(heartbeat.getCpuUsagePercent())
                    .memoryUsagePercent(heartbeat.getMemoryUsagePercent())
                    .freeStorageMB(telemetry.getFreeStorageMB())
                    .background(Boolean.TRUE.equals(heartbeat.getBackground()))
                    .build());
            telemetry.setLastSampleAt(now);
        }
    }

    public void recordDisconnect(DeviceEntity device, Instant now) {
        sessionRepository
                .findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc(device.getId())
                .ifPresent(session -> close(session, now, END_DISCONNECTED));
    }

    @Transactional
    public DeviceHistoryResponseDTO getHistory(String deviceId, String email, int hours) {
        DeviceEntity device = deviceRepository.findByIdAndIsDeletedFalse(deviceId)
                .filter(owned -> owned.getUser().getEmail().equalsIgnoreCase(email))
                .orElseThrow(() -> new EntityNotFoundException("Dispositivo no encontrado."));
        Instant to = Instant.now();
        Instant from = to.minus(Duration.ofHours(Math.max(1, Math.min(hours, MAX_HOURS))));

        List<DeviceHistoryResponseDTO.Sample> samples = sampleRepository
                .findByDevice_IdAndCapturedAtGreaterThanEqualOrderByCapturedAtAsc(deviceId, from)
                .stream()
                .map(sample -> new DeviceHistoryResponseDTO.Sample(
                        sample.getCapturedAt(),
                        sample.getBatteryLevel(),
                        sample.getBatteryCharging(),
                        sample.getCpuUsagePercent(),
                        sample.getMemoryUsagePercent(),
                        sample.getFreeStorageMB(),
                        sample.isBackground()))
                .toList();

        Instant lastSeen = device.getLastSeen() == null ? null : device.getLastSeen().toInstant();
        boolean offlineNow = DeviceServiceImpl.STATUS_OFFLINE.equals(DeviceServiceImpl.resolveStatus(
                device.isOnline(), device.isBackground(), lastSeen, to));
        List<DeviceHistoryResponseDTO.Session> sessions = sessionRepository
                .findOverlapping(deviceId, Date.from(from))
                .stream()
                .map(session -> toSession(session, offlineNow, lastSeen))
                .toList();

        return new DeviceHistoryResponseDTO(from, to, samples, sessions);
    }

    /** Borra lo que superó la retención. Corre a diario a las 3:30 (hora del servidor). */
    @Scheduled(cron = "0 30 3 * * *")
    @Transactional
    public void purgeExpired() {
        Instant now = Instant.now();
        int samples = sampleRepository.deleteCapturedBefore(now.minus(SAMPLE_RETENTION));
        int sessions = sessionRepository.deleteEndedBefore(Date.from(now.minus(SESSION_RETENTION)));
        log.info("Historial depurado: {} muestras y {} sesiones antiguas eliminadas.", samples, sessions);
    }

    private DeviceHistoryResponseDTO.Session toSession(DeviceConnectionLogEntity session, boolean offlineNow,
                                                       Instant lastSeen) {
        Instant start = session.getConnectionTime().toInstant();
        if (session.getDisconnectionTime() != null) {
            return new DeviceHistoryResponseDTO.Session(start, session.getDisconnectionTime().toInstant(),
                    session.getMessage(), session.getConnectionType());
        }
        // Abierta pero sin señales recientes: aún no llegó el heartbeat que la cierra.
        if (offlineNow) {
            Instant end = lastSeen != null && lastSeen.isAfter(start) ? lastSeen : start;
            return new DeviceHistoryResponseDTO.Session(start, end, END_TIMEOUT, session.getConnectionType());
        }
        return new DeviceHistoryResponseDTO.Session(start, null, null, session.getConnectionType());
    }

    private void close(DeviceConnectionLogEntity session, Instant at, String reason) {
        Instant start = session.getConnectionTime().toInstant();
        session.setDisconnectionTime(Date.from(at.isBefore(start) ? start : at));
        session.setMessage(reason);
        sessionRepository.save(session);
    }
}
