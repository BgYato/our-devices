package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.models.dto.device.DeviceHeartbeatDTO;
import com.bgyato.our_devices.models.dto.device.DeviceHistoryResponseDTO;
import com.bgyato.our_devices.models.entities.DeviceConnectionLogEntity;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetryEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetrySampleEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceConnectionLogRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IDeviceTelemetrySampleRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DeviceHistoryServiceTest {

    @Mock
    private IDeviceTelemetrySampleRepository sampleRepository;
    @Mock
    private IDeviceConnectionLogRepository sessionRepository;
    @Mock
    private IDeviceRepository deviceRepository;

    @InjectMocks
    private DeviceHistoryService service;

    private static DeviceEntity device() {
        UserEntity owner = new UserEntity();
        owner.setId("owner-1");
        owner.setEmail("owner@example.com");
        DeviceEntity device = new DeviceEntity();
        device.setId("device-1");
        device.setUser(owner);
        return device;
    }

    private static DeviceConnectionLogEntity openSession(DeviceEntity device, Instant start) {
        return DeviceConnectionLogEntity.builder()
                .device(device)
                .connectionTime(Date.from(start))
                .build();
    }

    @Test
    void reconnectingAfterSilenceClosesOldSessionAtLastSignalAndOpensNewOne() {
        DeviceEntity device = device();
        Instant now = Instant.now();
        Instant lastSeen = now.minusSeconds(3600);
        DeviceConnectionLogEntity stale = openSession(device, now.minusSeconds(7200));
        when(sessionRepository.findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc("device-1"))
                .thenReturn(Optional.of(stale));

        service.recordHeartbeat(device, DeviceServiceImpl.STATUS_OFFLINE, lastSeen,
                new DeviceHeartbeatDTO(), new DeviceTelemetryEntity(), now);

        assertEquals(Date.from(lastSeen), stale.getDisconnectionTime());
        assertEquals(DeviceHistoryService.END_TIMEOUT, stale.getMessage());
        ArgumentCaptor<DeviceConnectionLogEntity> saved = ArgumentCaptor.forClass(DeviceConnectionLogEntity.class);
        verify(sessionRepository, times(2)).save(saved.capture());
        assertNull(saved.getAllValues().get(1).getDisconnectionTime(), "la nueva sesión queda abierta");
    }

    @Test
    void heartbeatWhileOnlineKeepsTheOpenSession() {
        DeviceEntity device = device();
        Instant now = Instant.now();
        when(sessionRepository.findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc("device-1"))
                .thenReturn(Optional.of(openSession(device, now.minusSeconds(600))));
        DeviceTelemetryEntity telemetry = new DeviceTelemetryEntity();
        telemetry.setLastSampleAt(now.minusSeconds(60));

        service.recordHeartbeat(device, DeviceServiceImpl.STATUS_ONLINE, now.minusSeconds(30),
                new DeviceHeartbeatDTO(), telemetry, now);

        verify(sessionRepository, never()).save(any());
        verify(sampleRepository, never()).save(any());
    }

    @Test
    void storesOneSampleEveryFiveMinutesUsingThisReportsCpu() {
        DeviceEntity device = device();
        Instant now = Instant.now();
        when(sessionRepository.findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc("device-1"))
                .thenReturn(Optional.of(openSession(device, now.minusSeconds(900))));
        DeviceTelemetryEntity telemetry = new DeviceTelemetryEntity();
        telemetry.setLastSampleAt(now.minusSeconds(301));
        telemetry.setCpuUsagePercent(80.0); // valor guardado de un reporte anterior
        telemetry.setBatteryLevel(64);
        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setBackground(true); // en segundo plano no llega CPU

        service.recordHeartbeat(device, DeviceServiceImpl.STATUS_BACKGROUND, now.minusSeconds(300),
                heartbeat, telemetry, now);

        ArgumentCaptor<DeviceTelemetrySampleEntity> sample = ArgumentCaptor.forClass(DeviceTelemetrySampleEntity.class);
        verify(sampleRepository).save(sample.capture());
        assertNull(sample.getValue().getCpuUsagePercent(), "no repite la CPU guardada");
        assertEquals(64, sample.getValue().getBatteryLevel());
        assertTrue(sample.getValue().isBackground());
        assertEquals(now, telemetry.getLastSampleAt());
    }

    @Test
    void disconnectClosesTheOpenSession() {
        DeviceEntity device = device();
        Instant now = Instant.now();
        DeviceConnectionLogEntity open = openSession(device, now.minusSeconds(600));
        when(sessionRepository.findFirstByDevice_IdAndDisconnectionTimeIsNullOrderByConnectionTimeDesc("device-1"))
                .thenReturn(Optional.of(open));

        service.recordDisconnect(device, now);

        assertEquals(Date.from(now), open.getDisconnectionTime());
        assertEquals(DeviceHistoryService.END_DISCONNECTED, open.getMessage());
    }

    @Test
    void historyEndsAnOpenSessionAtLastSignalWhenDeviceIsOffline() {
        DeviceEntity device = device();
        Instant lastSeen = Instant.now().minusSeconds(1800).truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
        device.setOnline(true);
        device.setLastSeen(Date.from(lastSeen)); // en primer plano: 90 s de ventana, ya está offline
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(sampleRepository.findByDevice_IdAndCapturedAtGreaterThanEqualOrderByCapturedAtAsc(eq("device-1"), any()))
                .thenReturn(List.of());
        when(sessionRepository.findOverlapping(eq("device-1"), any()))
                .thenReturn(List.of(openSession(device, lastSeen.minusSeconds(3600))));

        DeviceHistoryResponseDTO history = service.getHistory("device-1", "owner-1", 24);

        assertEquals(1, history.sessions().size());
        assertEquals(lastSeen, history.sessions().get(0).end());
        assertEquals(DeviceHistoryService.END_TIMEOUT, history.sessions().get(0).endReason());
    }

    @Test
    void historyRejectsAnotherUsersDevice() {
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device()));

        assertThrows(RuntimeException.class,
                () -> service.getHistory("device-1", "intruder-1", 24));
        verifyNoInteractions(sampleRepository);
    }
}
