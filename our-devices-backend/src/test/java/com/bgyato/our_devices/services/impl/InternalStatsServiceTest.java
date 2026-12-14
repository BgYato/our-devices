package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.models.dto.internal.InternalStatsDTO;
import com.bgyato.our_devices.models.dto.internal.ReportsHealthDTO;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IDeviceTelemetryRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Date;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class InternalStatsServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-14T15:00:00Z");

    @Mock
    private IDeviceRepository deviceRepository;
    @Mock
    private IDeviceTelemetryRepository telemetryRepository;
    @Mock
    private IUserRepository userRepository;

    private InternalStatsService service;

    @BeforeEach
    void setUp() {
        service = new InternalStatsService(deviceRepository, telemetryRepository, userRepository, 180,
                Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static Date ago(Duration duration) {
        return Date.from(NOW.minus(duration));
    }

    @Test
    void statsCountsPresenceTypesAndBattery() {
        when(deviceRepository.countByIsDeletedFalse()).thenReturn(5L);
        when(deviceRepository.findPresenceSince(any())).thenReturn(List.of(
                new Object[]{true, false, ago(Duration.ofSeconds(30))},   // online
                new Object[]{true, true, ago(Duration.ofMinutes(20))},    // segundo plano
                new Object[]{true, false, ago(Duration.ofMinutes(10))},   // venció la ventana de 90 s
                new Object[]{false, false, ago(Duration.ofSeconds(5))}    // marcado offline
        ));
        when(deviceRepository.countByType()).thenReturn(List.of(
                new Object[]{"Laptop", 2L},
                new Object[]{"Móvil", 2L},
                new Object[]{null, 1L}
        ));
        when(deviceRepository.countReportedSince(any())).thenReturn(3L, 4L);
        when(telemetryRepository.countLowBatterySince(any(), eq(InternalStatsService.LOW_BATTERY_PERCENT))).thenReturn(1L);
        when(userRepository.countByIsDeletedFalse()).thenReturn(2L);
        Date last = ago(Duration.ofSeconds(5));
        when(deviceRepository.findLatestLastSeen()).thenReturn(Optional.of(last));

        InternalStatsDTO stats = service.stats();

        assertEquals(NOW, stats.generatedAt());
        assertEquals(2L, stats.users());
        assertEquals(last.toInstant(), stats.lastReportAt());
        InternalStatsDTO.Devices d = stats.devices();
        assertEquals(5L, d.total());
        assertEquals(1L, d.online());
        assertEquals(1L, d.background());
        assertEquals(3L, d.offline());
        assertEquals(3L, d.reportedLastHour());
        assertEquals(4L, d.reportedLast24h());
        assertEquals(1L, d.lowBattery());
        assertEquals(2L, d.byType().get("Laptop"));
        assertEquals(1L, d.byType().get("Sin tipo"));
    }

    @Test
    void reportsHealthIsUpWithinTheMargin() {
        when(deviceRepository.findLatestLastSeen()).thenReturn(Optional.of(ago(Duration.ofMinutes(179))));

        ReportsHealthDTO health = service.reportsHealth();

        assertEquals(InternalStatsService.STATUS_UP, health.status());
        assertEquals(179L, health.silenceMinutes());
        assertEquals(180L, health.maxSilenceMinutes());
    }

    @Test
    void reportsHealthIsStaleAfterTheMargin() {
        when(deviceRepository.findLatestLastSeen()).thenReturn(Optional.of(ago(Duration.ofMinutes(181))));

        assertEquals(InternalStatsService.STATUS_STALE, service.reportsHealth().status());
    }

    @Test
    void reportsHealthWithoutDevicesIsNotADowntime() {
        when(deviceRepository.findLatestLastSeen()).thenReturn(Optional.empty());

        ReportsHealthDTO health = service.reportsHealth();

        assertEquals(InternalStatsService.STATUS_NO_DEVICES, health.status());
        assertNull(health.lastReportAt());
    }
}
