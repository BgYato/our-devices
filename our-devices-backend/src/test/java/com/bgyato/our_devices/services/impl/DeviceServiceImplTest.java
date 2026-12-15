package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.dto.device.DeviceHeartbeatDTO;
import com.bgyato.our_devices.models.dto.device.DevicesCreateDTO;
import com.bgyato.our_devices.models.dto.device.DevicesResponseDTO;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetryEntity;
import com.bgyato.our_devices.models.entities.DeviceTypeEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IDeviceTelemetryRepository;
import com.bgyato.our_devices.repositories.IDeviceTypeRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;
import java.util.Date;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DeviceServiceImplTest {

    @Mock
    private IDeviceRepository deviceRepository;
    @Mock
    private IUserRepository userRepository;
    @Mock
    private IDeviceTypeRepository deviceTypeRepository;
    @Mock
    private IDeviceTelemetryRepository telemetryRepository;
    @Mock
    private DeviceHistoryService historyService;

    @Mock
    private LocationHistoryService locationHistoryService;

    @InjectMocks
    private DeviceServiceImpl service;

    @Test
    void refusesToReadAnotherUsersDevice() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));

        assertThrows(
                EntityNotFoundException.class,
                () -> service.getDeviceById("device-1", "other-1"));

        verify(deviceRepository, never()).save(any());
    }

    @Test
    void heartbeatUsesServerTimeAndStoresOnlyLatestTelemetry() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        DeviceTelemetryEntity currentTelemetry = DeviceTelemetryEntity.builder()
                .id("telemetry-1")
                .device(device)
                .build();
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1"))
                .thenReturn(Optional.empty(), Optional.of(currentTelemetry));
        when(telemetryRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setIpAddress("192.168.1.50");
        heartbeat.setBatteryLevel(81);
        heartbeat.setCpuUsagePercent(24.5);
        heartbeat.setMemoryUsagePercent(48.0);
        heartbeat.setFreeStorageMB(512000L);
        DevicesResponseDTO response = service.heartbeat(heartbeat, "device-1", "owner-1");
        DeviceHeartbeatDTO nextHeartbeat = new DeviceHeartbeatDTO();
        nextHeartbeat.setIpAddress("192.168.1.51");
        nextHeartbeat.setBatteryLevel(75);
        nextHeartbeat.setCpuUsagePercent(12.0);
        nextHeartbeat.setMemoryUsagePercent(40.0);
        nextHeartbeat.setFreeStorageMB(400000L);
        DevicesResponseDTO latestResponse = service.heartbeat(
                nextHeartbeat, "device-1", "owner-1");

        assertTrue(response.getIsOnline());
        assertNotNull(response.getLastSeen());
        Instant lastSeen = Instant.parse(latestResponse.getLastSeen());
        assertTrue(lastSeen.isAfter(Instant.now().minusSeconds(10)));
        assertTrue(lastSeen.isBefore(Instant.now().plusSeconds(1)));
        assertEquals(75, latestResponse.getTelemetry().getBatteryLevel());
        assertEquals(12.0, latestResponse.getTelemetry().getCpuUsagePercent());
        assertEquals(40.0, latestResponse.getTelemetry().getMemoryUsagePercent());
        assertEquals(400000L, latestResponse.getTelemetry().getFreeStorageMB());
        assertNotNull(latestResponse.getTelemetry().getCapturedAt());
        verify(telemetryRepository, times(2)).save(any(DeviceTelemetryEntity.class));
    }

    @Test
    void heartbeatStoresMobileStorageAndOptInLocation() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.empty());
        when(telemetryRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setFreeStorageMB(128000L);
        heartbeat.setTotalStorageMB(512000L);
        heartbeat.setTotalMemoryMB(8192L);
        heartbeat.setLatitude(4.7110);
        heartbeat.setLongitude(-74.0721);
        heartbeat.setLocationAccuracyMeters(12.5);
        heartbeat.setLocationSharingEnabled(true);

        DevicesResponseDTO response = service.heartbeat(heartbeat, "device-1", "owner-1");

        assertEquals(128000L, response.getTelemetry().getFreeStorageMB());
        assertEquals(512000L, response.getTelemetry().getTotalStorageMB());
        assertEquals(8192L, response.getTelemetry().getTotalMemoryMB());
        assertEquals(4.7110, response.getTelemetry().getLatitude());
        assertEquals(-74.0721, response.getTelemetry().getLongitude());
        assertEquals(12.5, response.getTelemetry().getLocationAccuracyMeters());
        assertTrue(response.getTelemetry().getLocationSharingEnabled());
        assertNotNull(response.getTelemetry().getLocationCapturedAt());
    }

    @Test
    void heartbeatStoresAudioAndNetworkMetricsAndClearsOptedOutSsid() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        DeviceTelemetryEntity currentTelemetry = DeviceTelemetryEntity.builder()
                .id("telemetry-1")
                .device(device)
                .build();
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1"))
                .thenReturn(Optional.empty(), Optional.of(currentTelemetry));
        when(telemetryRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO optedInHeartbeat = new DeviceHeartbeatDTO();
        optedInHeartbeat.setNetworkType("WIFI");
        optedInHeartbeat.setWifiSsid("Home Wi-Fi");
        optedInHeartbeat.setWifiSsidSharingEnabled(true);
        optedInHeartbeat.setAudioVolumePercent(42);
        optedInHeartbeat.setAudioMuted(false);

        DevicesResponseDTO optedInResponse = service.heartbeat(
                optedInHeartbeat, "device-1", "owner-1");

        assertEquals("WIFI", optedInResponse.getTelemetry().getNetworkType());
        assertEquals("Home Wi-Fi", optedInResponse.getTelemetry().getWifiSsid());
        assertEquals(42, optedInResponse.getTelemetry().getAudioVolumePercent());
        assertFalse(optedInResponse.getTelemetry().getAudioMuted());
        assertTrue(optedInResponse.getTelemetry().getWifiSsidSharingEnabled());

        DeviceHeartbeatDTO optedOutHeartbeat = new DeviceHeartbeatDTO();
        optedOutHeartbeat.setWifiSsidSharingEnabled(false);

        DevicesResponseDTO optedOutResponse = service.heartbeat(
                optedOutHeartbeat, "device-1", "owner-1");

        assertFalse(optedOutResponse.getTelemetry().getWifiSsidSharingEnabled());
        assertNull(optedOutResponse.getTelemetry().getWifiSsid());
    }

    @Test
    void disablingLocationSharingClearsPreviouslyStoredCoordinates() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        DeviceTelemetryEntity currentTelemetry = DeviceTelemetryEntity.builder()
                .id("telemetry-1")
                .device(device)
                .latitude(4.7110)
                .longitude(-74.0721)
                .locationAccuracyMeters(12.5)
                .locationCapturedAt(Instant.now())
                .locationSharingEnabled(true)
                .build();
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.of(currentTelemetry));
        when(telemetryRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setLocationSharingEnabled(false);

        DevicesResponseDTO response = service.heartbeat(heartbeat, "device-1", "owner-1");

        assertFalse(response.getTelemetry().getLocationSharingEnabled());
        assertNull(response.getTelemetry().getLatitude());
        assertNull(response.getTelemetry().getLongitude());
        assertNull(response.getTelemetry().getLocationCapturedAt());
    }

    @Test
    void staleDeviceHeartbeatIsReportedOffline() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        device.setOnline(true);
        device.setLastSeen(Date.from(Instant.now().minusSeconds(91)));
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));

        DevicesResponseDTO response = service.getDeviceById("device-1", "owner-1");

        assertFalse(response.getIsOnline());
        assertEquals("offline", response.getStatus());
    }

    @Test
    void backgroundHeartbeatKeepsFullMetricsAndReportsBackgroundStatus() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        DeviceTelemetryEntity stored = DeviceTelemetryEntity.builder()
                .device(device)
                .freeStorageMB(2048L)
                .totalStorageMB(65536L)
                .audioVolumePercent(40)
                .networkType("WIFI")
                .wifiSsid("Casa")
                .wifiSsidSharingEnabled(true)
                .build();
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.of(stored));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setBackground(true);
        heartbeat.setBatteryLevel(55);
        heartbeat.setNetworkType("CELLULAR");
        heartbeat.setLocationSharingEnabled(true);
        heartbeat.setLatitude(4.6);
        heartbeat.setLongitude(-74.08);

        DevicesResponseDTO response = service.heartbeat(heartbeat, "device-1", "owner-1");

        assertEquals("background", response.getStatus());
        assertTrue(response.getIsOnline());
        assertEquals(55, stored.getBatteryLevel());
        assertEquals(2048L, stored.getFreeStorageMB());
        assertEquals(40, stored.getAudioVolumePercent());
        assertEquals("CELLULAR", stored.getNetworkType());
        assertNull(stored.getWifiSsid(), "otra red: el SSID anterior ya no aplica");
        assertEquals(4.6, stored.getLatitude());
    }

    @Test
    void cellularDetailsAreKeptOnlyWhileOnMobileData() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        DeviceTelemetryEntity stored = DeviceTelemetryEntity.builder().device(device).build();
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.of(stored));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO cellular = new DeviceHeartbeatDTO();
        cellular.setNetworkType("CELLULAR");
        cellular.setCellularGeneration("5G");
        cellular.setCellularOperator("  Claro ");
        cellular.setCellularSignalLevel(3);
        DevicesResponseDTO response = service.heartbeat(cellular, "device-1", "owner-1");

        assertEquals("5G", response.getTelemetry().getCellularGeneration());
        assertEquals("Claro", response.getTelemetry().getCellularOperator());
        assertEquals(3, response.getTelemetry().getCellularSignalLevel());

        // En segundo plano, al pasar a Wi-Fi, los datos móviles ya no aplican.
        DeviceHeartbeatDTO wifi = new DeviceHeartbeatDTO();
        wifi.setBackground(true);
        wifi.setNetworkType("WIFI");
        wifi.setCellularGeneration("4G");
        service.heartbeat(wifi, "device-1", "owner-1");

        assertNull(stored.getCellularGeneration());
        assertNull(stored.getCellularOperator());
        assertNull(stored.getCellularSignalLevel());
    }

    @Test
    void remoteAccessFollowsTheAgent() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.empty());
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setRemoteAccessEnabled(true);
        assertTrue(service.heartbeat(heartbeat, "device-1", "owner-1").isRemoteAccessEnabled());

        // Un agente que no maneja la opción (móvil, versión anterior) no toca el valor guardado.
        DeviceHeartbeatDTO legacy = new DeviceHeartbeatDTO();
        assertTrue(service.heartbeat(legacy, "device-1", "owner-1").isRemoteAccessEnabled());

        heartbeat.setRemoteAccessEnabled(false);
        assertFalse(service.heartbeat(heartbeat, "device-1", "owner-1").isRemoteAccessEnabled());
        assertFalse(device.isRemoteAccessEnabled());
    }

    @Test
    void backgroundHeartbeatDoesNotTouchRemoteAccess() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        device.setRemoteAccessEnabled(true);
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.empty());
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setBackground(true);
        heartbeat.setRemoteAccessEnabled(false);
        service.heartbeat(heartbeat, "device-1", "owner-1");

        assertTrue(device.isRemoteAccessEnabled());
    }

    @Test
    void backgroundDeviceStaysActiveLongerThanForegroundWindow() {
        Instant now = Instant.now();
        Instant tenMinutesAgo = now.minusSeconds(600);

        assertEquals("background", DeviceServiceImpl.resolveStatus(true, true, tenMinutesAgo, now));
        assertEquals("offline", DeviceServiceImpl.resolveStatus(true, false, tenMinutesAgo, now));
        assertEquals("offline", DeviceServiceImpl.resolveStatus(true, true, now.minusSeconds(46 * 60), now));
        assertEquals("offline", DeviceServiceImpl.resolveStatus(false, true, now, now));
    }

    @Test
    void foregroundHeartbeatClearsBackgroundFlag() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        device.setBackground(true);
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(telemetryRepository.findByDevice_Id("device-1")).thenReturn(Optional.empty());
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        DevicesResponseDTO response = service.heartbeat(new DeviceHeartbeatDTO(), "device-1", "owner-1");

        assertFalse(device.isBackground());
        assertEquals("online", response.getStatus());
    }

    @Test
    void disconnectImmediatelyMarksDeviceOffline() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        device.setOnline(true);
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(deviceRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));

        service.disconnect("device-1", "owner-1");

        assertFalse(device.isOnline());
        verify(deviceRepository).save(device);
    }

    @Test
    void createsAndAssignsRequestedDeviceType() {
        UserEntity user = UserEntity.builder()
                .id("owner-1")
                .email("owner@example.com")
                .firstName("Test")
                .lastName("User")
                .build();
        DeviceTypeEntity laptop = DeviceTypeEntity.builder().id("type-laptop").name("Laptop").build();
        when(userRepository.findByIdAndIsDeletedFalse("owner-1")).thenReturn(Optional.of(user));
        when(deviceRepository.findByUser_IdAndNameIgnoreCaseAndIsDeletedFalse("owner-1", "Laptop test"))
                .thenReturn(Optional.empty());
        when(deviceTypeRepository.findByNameIgnoreCaseAndIsDeletedFalse("Laptop"))
                .thenReturn(Optional.empty());
        when(deviceTypeRepository.save(any(DeviceTypeEntity.class))).thenReturn(laptop);
        when(deviceRepository.save(any(DeviceEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        DevicesCreateDTO dto = new DevicesCreateDTO();
        dto.setName("Laptop test");
        dto.setDeviceTypeName("Laptop");
        DevicesResponseDTO response = service.saveDevice(dto, "owner-1");

        assertEquals("Laptop", response.getDeviceTypeName());
        verify(deviceTypeRepository).save(any(DeviceTypeEntity.class));
    }

    @Test
    void infersDesktopTypeForLegacyDeviceWithoutType() {
        DeviceEntity device = deviceOwnedBy("owner-1");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));

        DevicesResponseDTO response = service.getDeviceById("device-1", "owner-1");

        assertEquals("Escritorio", response.getDeviceTypeName());
    }

    private DeviceEntity deviceOwnedBy(String userId) {
        UserEntity user = UserEntity.builder()
                .id(userId)
                .email("owner@example.com")
                .firstName("Test")
                .lastName("User")
                .build();
        return DeviceEntity.builder()
                .id("device-1")
                .name("Test device")
                .user(user)
                .build();
    }
}
