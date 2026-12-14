package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetryEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IAlertSettingsRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.client.HttpClientErrorException;

import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AlertMonitorTest {

    private static final Instant NOW = Instant.parse("2026-12-14T15:00:00Z");

    private final IAlertSettingsRepository settingsRepository = mock(IAlertSettingsRepository.class);
    private final IUserRepository userRepository = mock(IUserRepository.class);
    private final IDeviceRepository deviceRepository = mock(IDeviceRepository.class);
    private final AlertChannel email = mock(AlertChannel.class);
    private final AlertChannel telegram = mock(AlertChannel.class);
    private AlertMonitor monitor;

    private final UserEntity user = UserEntity.builder().id("u1").email("jane@example.com").build();
    private final AlertSettingsEntity settings = AlertSettingsEntity.builder()
            .userId("u1").offlineEnabled(true).offlineHours(6).lowBatteryEnabled(true).lowBatteryPercent(15).build();

    @BeforeEach
    void setUp() {
        monitor = new AlertMonitor(settingsRepository, userRepository, deviceRepository, List.of(email, telegram),
                mock(PlatformTransactionManager.class), "America/Bogota");
        when(email.name()).thenReturn("email");
        when(telegram.name()).thenReturn("telegram");
        when(email.available()).thenReturn(true);
        when(email.enabledFor(any(), any())).thenReturn(true);
        when(settingsRepository.findWithAnyRuleEnabled()).thenReturn(List.of(settings));
        when(userRepository.findByIdAndIsDeletedFalse("u1")).thenReturn(Optional.of(user));
    }

    private DeviceEntity device(String id, String name, Duration silence, Integer battery, Boolean charging) {
        DeviceEntity device = DeviceEntity.builder().id(id).name(name).user(user)
                .lastSeen(Date.from(NOW.minus(silence))).build();
        device.setTelemetry(DeviceTelemetryEntity.builder().batteryLevel(battery).batteryCharging(charging).build());
        return device;
    }

    @Test
    void sendsOneCombinedMessageAndMarksEachAlert() {
        when(deviceRepository.findByUserIdAndIsDeletedFalse("u1")).thenReturn(List.of(
                device("d1", "Laptop", Duration.ofHours(7), null, null),
                device("d2", "Teléfono", Duration.ofMinutes(3), 9, false),
                device("d3", "Tablet", Duration.ofMinutes(3), 80, false)));

        monitor.check(NOW);

        ArgumentCaptor<AlertMessage> message = ArgumentCaptor.forClass(AlertMessage.class);
        verify(email).send(eq(settings), eq(user), message.capture());
        assertEquals("OurDevices: 2 alertas de tus dispositivos", message.getValue().subject());
        assertTrue(message.getValue().text().contains("«Laptop» no reporta desde hace 7 h (último reporte: 14/12/2026 03:00)"),
                message.getValue().text());
        assertTrue(message.getValue().text().contains("«Teléfono» tiene 9 % de batería y no está cargando."));
        verify(deviceRepository).markOfflineAlertSent(List.of("d1"), NOW);
        verify(deviceRepository).markLowBatteryAlertSent(List.of("d2"), NOW);
        verify(telegram, never()).send(any(), any(), any());
    }

    @Test
    void failedDeliveryIsNotMarkedSoItRetries() {
        when(deviceRepository.findByUserIdAndIsDeletedFalse("u1")).thenReturn(List.of(
                device("d1", "Laptop", Duration.ofHours(7), null, null)));
        doThrow(new HttpClientErrorException(HttpStatus.BAD_REQUEST)).when(email).send(any(), any(), any());

        monitor.check(NOW);

        verify(deviceRepository, never()).markOfflineAlertSent(anyCollection(), any());
    }

    @Test
    void oneWorkingChannelIsEnough() {
        when(telegram.available()).thenReturn(true);
        when(telegram.enabledFor(any(), any())).thenReturn(true);
        doThrow(new IllegalStateException("smtp")).when(email).send(any(), any(), any());
        when(deviceRepository.findByUserIdAndIsDeletedFalse("u1")).thenReturn(List.of(
                device("d1", "Laptop", Duration.ofHours(7), null, null)));

        monitor.check(NOW);

        verify(telegram).send(any(), any(), any());
        verify(deviceRepository).markOfflineAlertSent(List.of("d1"), NOW);
    }

    @Test
    void rearmsLowBatteryOnceTheDeviceCharges() {
        DeviceEntity charging = device("d2", "Teléfono", Duration.ofMinutes(1), 12, true);
        charging.setLowBatteryAlertSentAt(NOW.minus(Duration.ofHours(1)));
        when(deviceRepository.findByUserIdAndIsDeletedFalse("u1")).thenReturn(List.of(charging));

        monitor.check(NOW);

        verify(deviceRepository).markLowBatteryAlertSent(List.of("d2"), null);
        verify(email, never()).send(any(), any(), any());
    }

    @Test
    void nothingIsCheckedWithoutAnyConfiguredChannel() {
        when(email.available()).thenReturn(false);

        monitor.check(NOW);

        verifyNoInteractions(settingsRepository, deviceRepository);
    }

    @Test
    void telegramErrorsAreLoggedWithoutTheBotTokenUrl() {
        assertEquals("HTTP 401", AlertMonitor.describe(
                new HttpClientErrorException(HttpStatus.UNAUTHORIZED, "https://api.telegram.org/bot123:SECRET/sendMessage")));
    }
}
