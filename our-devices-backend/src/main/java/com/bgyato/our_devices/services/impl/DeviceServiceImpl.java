package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.EntityAlreadyExistsException;
import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.dto.device.*;
import com.bgyato.our_devices.models.entities.*;
import com.bgyato.our_devices.repositories.*;
import com.bgyato.our_devices.services.interfaces.IDeviceService;
import jakarta.transaction.Transactional;
import lombok.AllArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
@AllArgsConstructor
public class DeviceServiceImpl implements IDeviceService {

    private static final Duration ONLINE_WINDOW = Duration.ofSeconds(90);
    /**
     * Los reportes en segundo plano del móvil los programa el sistema (cada 15 min como mínimo en
     * Android, sin garantía en iOS), así que se aceptan durante más tiempo.
     */
    private static final Duration BACKGROUND_WINDOW = Duration.ofMinutes(45);
    static final String STATUS_ONLINE = "online";
    static final String STATUS_BACKGROUND = "background";
    static final String STATUS_OFFLINE = "offline";
    /** Tipo de red que envía el móvil (expo-network) con datos móviles. */
    static final String NETWORK_CELLULAR = "CELLULAR";
    private static final Set<String> DEVICE_TYPE_NAMES = Set.of("Escritorio", "Laptop", "Móvil");

    private final IDeviceRepository deviceRepository;
    private final IUserRepository userRepository;
    private final IDeviceTypeRepository deviceTypeRepository;
    private final IDeviceTelemetryRepository telemetryRepository;
    private final DeviceHistoryService historyService;
    private final LocationHistoryService locationHistoryService;

    @Override
    @Transactional
    public DevicesResponseDTO saveDevice(DevicesCreateDTO dto, String userId) {
        UserEntity user = userRepository.findByIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new EntityNotFoundException("Usuario autenticado no encontrado."));

        deviceRepository.findByUser_IdAndNameIgnoreCaseAndIsDeletedFalse(user.getId(), dto.getName())
                .ifPresent(device -> {
                    throw new EntityAlreadyExistsException("Ya existe un dispositivo con ese nombre para este usuario.");
                });

        DeviceTypeEntity deviceType = resolveDeviceType(dto.getDeviceTypeId(), dto.getDeviceTypeName());

        DeviceEntity device = DeviceEntity.builder()
                .user(user)
                .deviceType(deviceType)
                .name(dto.getName())
                .customName(dto.getCustomName())
                .hostname(dto.getHostname())
                .osName(dto.getOsName())
                .osVersion(dto.getOsVersion())
                .ipAddress(dto.getIpAddress())
                .macAddress(dto.getMacAddress())
                .isOnline(false)
                .isDeleted(false)
                .dateCreation(new Date())
                .build();

        return mapToResponse(deviceRepository.save(device));
    }

    @Override
    @Transactional
    public DevicesResponseDTO updateDevice(DevicesUpdateDTO dto, String id, String userId) {
        DeviceEntity device = findOwnedDevice(id, userId);

        if (dto.getName() != null && !dto.getName().equalsIgnoreCase(device.getName())) {
            deviceRepository.findByUser_IdAndNameIgnoreCaseAndIsDeletedFalse(device.getUser().getId(), dto.getName())
                    .ifPresent(existing -> {
                        throw new EntityAlreadyExistsException("Ya existe otro dispositivo con ese nombre.");
                    });
            device.setName(dto.getName());
        }

        if (dto.getCustomName() != null) {
            device.setCustomName(dto.getCustomName());
        }

        if (dto.getDeviceTypeId() != null || dto.getDeviceTypeName() != null) {
            device.setDeviceType(resolveDeviceType(dto.getDeviceTypeId(), dto.getDeviceTypeName()));
        }

        return mapToResponse(deviceRepository.save(device));
    }

    @Override
    @Transactional
    public DevicesResponseDTO heartbeat(DeviceHeartbeatDTO heartbeat, String id, String userId) {
        DeviceEntity device = findOwnedDevice(id, userId);
        Instant now = Instant.now();

        boolean background = Boolean.TRUE.equals(heartbeat.getBackground());
        Instant previousLastSeen = device.getLastSeen() == null ? null : device.getLastSeen().toInstant();
        String previousStatus = resolveStatus(device.isOnline(), device.isBackground(), previousLastSeen, now);
        device.setLastSeen(Date.from(now));
        device.setOnline(true);
        device.setBackground(background);
        if (heartbeat.getIpAddress() != null && !heartbeat.getIpAddress().isBlank()) {
            device.setIpAddress(heartbeat.getIpAddress());
        }
        if (!background || heartbeat.getBatteryLevel() != null) {
            device.setBatteryLevel(heartbeat.getBatteryLevel());
        }
        if (!background && heartbeat.getRemoteAccessEnabled() != null) {
            device.setRemoteAccessEnabled(Boolean.TRUE.equals(heartbeat.getRemoteAccessEnabled()));
        }

        DeviceTelemetryEntity telemetry = telemetryRepository.findByDevice_Id(id)
                .orElseGet(() -> DeviceTelemetryEntity.builder().device(device).build());
        if (background) {
            applyBackgroundTelemetry(telemetry, heartbeat);
        } else {
            applyFullTelemetry(telemetry, heartbeat);
        }
        applyLocation(telemetry, heartbeat, now);
        telemetry.setCapturedAt(now);
        historyService.recordHeartbeat(device, previousStatus, previousLastSeen, heartbeat, telemetry, now);
        locationHistoryService.record(device, heartbeat, now);
        device.setTelemetry(telemetry);
        telemetryRepository.save(telemetry);

        return mapToResponse(deviceRepository.save(device));
    }

    @Override
    @Transactional
    public void disconnect(String id, String userId) {
        DeviceEntity device = findOwnedDevice(id, userId);
        device.setOnline(false);
        device.setBackground(false);
        historyService.recordDisconnect(device, Instant.now());
        deviceRepository.save(device);
    }

    @Override
    @Transactional
    public DevicesResponseDTO getDeviceById(String id, String userId) {
        return mapToResponse(findOwnedDevice(id, userId));
    }

    @Override
    @Transactional
    public List<DevicesResponseDTO> getDevicesByUserId(String userId, String currentUserId) {
        UserEntity user = userRepository.findByIdAndIsDeletedFalse(currentUserId)
                .filter(account -> account.getId().equals(userId))
                .orElseThrow(() -> new EntityNotFoundException("No se encontró el recurso solicitado."));
        return mapDevices(deviceRepository.findByUserIdAndIsDeletedFalse(user.getId()));
    }

    @Override
    @Transactional
    public List<DevicesResponseDTO> getDevicesForCurrentUser(String userId) {
        UserEntity user = userRepository.findByIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new EntityNotFoundException("Usuario autenticado no encontrado."));
        return mapDevices(deviceRepository.findByUserIdAndIsDeletedFalse(user.getId()));
    }

    @Override
    @Transactional
    public void deleteDevice(String id, String userId) {
        DeviceEntity device = findOwnedDevice(id, userId);
        device.setDeleted(true);
        device.setOnline(false);
        deviceRepository.save(device);
    }

    private void applyFullTelemetry(DeviceTelemetryEntity telemetry, DeviceHeartbeatDTO heartbeat) {
        telemetry.setBatteryLevel(heartbeat.getBatteryLevel());
        telemetry.setBatteryCharging(heartbeat.getBatteryCharging());
        telemetry.setBatteryMinutesLeft(heartbeat.getBatteryMinutesLeft());
        telemetry.setCpuUsagePercent(heartbeat.getCpuUsagePercent());
        telemetry.setMemoryUsagePercent(heartbeat.getMemoryUsagePercent());
        telemetry.setFreeStorageMB(heartbeat.getFreeStorageMB());
        telemetry.setTotalStorageMB(heartbeat.getTotalStorageMB());
        telemetry.setTotalMemoryMB(heartbeat.getTotalMemoryMB());
        telemetry.setNetworkType(heartbeat.getNetworkType());
        applyCellular(telemetry, heartbeat);
        telemetry.setAudioVolumePercent(heartbeat.getAudioVolumePercent());
        telemetry.setAudioMuted(heartbeat.getAudioMuted());
        if (heartbeat.getWifiSsidSharingEnabled() != null) {
            telemetry.setWifiSsidSharingEnabled(heartbeat.getWifiSsidSharingEnabled());
            telemetry.setWifiSsid(
                    heartbeat.getWifiSsidSharingEnabled() ? heartbeat.getWifiSsid() : null);
        }
    }

    /**
     * Reporte ligero: solo pisa lo que llega. Si el teléfono cambió de red, el SSID guardado ya
     * no corresponde y se borra.
     */
    private void applyBackgroundTelemetry(DeviceTelemetryEntity telemetry, DeviceHeartbeatDTO heartbeat) {
        if (heartbeat.getBatteryLevel() != null) {
            telemetry.setBatteryLevel(heartbeat.getBatteryLevel());
        }
        if (heartbeat.getBatteryCharging() != null) {
            telemetry.setBatteryCharging(heartbeat.getBatteryCharging());
            telemetry.setBatteryMinutesLeft(heartbeat.getBatteryMinutesLeft());
        }
        if (heartbeat.getNetworkType() != null) {
            if (!heartbeat.getNetworkType().equalsIgnoreCase(String.valueOf(telemetry.getNetworkType()))) {
                telemetry.setWifiSsid(null);
            }
            telemetry.setNetworkType(heartbeat.getNetworkType());
            applyCellular(telemetry, heartbeat);
        }
    }

    /** Los datos móviles solo valen mientras el teléfono usa datos móviles; con otra red se borran. */
    private void applyCellular(DeviceTelemetryEntity telemetry, DeviceHeartbeatDTO heartbeat) {
        boolean cellular = NETWORK_CELLULAR.equalsIgnoreCase(heartbeat.getNetworkType());
        telemetry.setCellularGeneration(cellular ? heartbeat.getCellularGeneration() : null);
        telemetry.setCellularOperator(cellular ? blankToNull(heartbeat.getCellularOperator()) : null);
        telemetry.setCellularSignalLevel(cellular ? heartbeat.getCellularSignalLevel() : null);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private void applyLocation(DeviceTelemetryEntity telemetry, DeviceHeartbeatDTO heartbeat, Instant now) {
        if (heartbeat.getLocationSharingEnabled() == null) {
            return;
        }
        telemetry.setLocationSharingEnabled(heartbeat.getLocationSharingEnabled());
        if (!heartbeat.getLocationSharingEnabled()) {
            telemetry.setLatitude(null);
            telemetry.setLongitude(null);
            telemetry.setLocationAccuracyMeters(null);
            telemetry.setLocationCapturedAt(null);
        } else if (heartbeat.getLatitude() != null && heartbeat.getLongitude() != null) {
            telemetry.setLatitude(heartbeat.getLatitude());
            telemetry.setLongitude(heartbeat.getLongitude());
            telemetry.setLocationAccuracyMeters(heartbeat.getLocationAccuracyMeters());
            telemetry.setLocationCapturedAt(now);
        }
    }

    static String resolveStatus(boolean flaggedOnline, boolean background, Instant lastSeen, Instant now) {
        if (!flaggedOnline || lastSeen == null) {
            return STATUS_OFFLINE;
        }
        Duration window = background ? BACKGROUND_WINDOW : ONLINE_WINDOW;
        if (lastSeen.isBefore(now.minus(window))) {
            return STATUS_OFFLINE;
        }
        return background ? STATUS_BACKGROUND : STATUS_ONLINE;
    }

    private DeviceEntity findOwnedDevice(String id, String userId) {
        return deviceRepository.findByIdAndIsDeletedFalse(id)
                .filter(device -> device.getUser().getId().equals(userId))
                .orElseThrow(() -> new EntityNotFoundException("Dispositivo no encontrado."));
    }

    private List<DevicesResponseDTO> mapDevices(List<DeviceEntity> devices) {
        return devices.stream().map(this::mapToResponse).toList();
    }

    private DeviceTypeEntity resolveDeviceType(String typeId, String typeName) {
        if (typeId != null && !typeId.isBlank()) {
            return deviceTypeRepository.findByIdAndIsDeletedFalse(typeId)
                    .orElseThrow(() -> new EntityNotFoundException(
                            "Tipo de dispositivo no encontrado con ID: " + typeId));
        }
        if (typeName == null || typeName.isBlank()) {
            return null;
        }

        String normalizedName = DEVICE_TYPE_NAMES.stream()
                .filter(name -> name.equalsIgnoreCase(typeName.trim()))
                .findFirst()
                .orElseThrow(() -> new EntityNotFoundException(
                        "Tipo inválido. Usa Escritorio, Laptop o Móvil."));

        return deviceTypeRepository.findByNameIgnoreCaseAndIsDeletedFalse(normalizedName)
                .orElseGet(() -> deviceTypeRepository.save(DeviceTypeEntity.builder()
                        .name(normalizedName)
                        .description("Tipo de dispositivo")
                        .isDeleted(false)
                        .build()));
    }

    private String getDeviceTypeName(DeviceEntity device) {
        if (device.getDeviceType() != null) {
            return device.getDeviceType().getName();
        }
        String osName = device.getOsName() == null ? "" : device.getOsName().toLowerCase(Locale.ROOT);
        if (osName.contains("android") || osName.contains("ios")) {
            return "Móvil";
        }
        if (device.getBatteryLevel() != null
                || (device.getTelemetry() != null && device.getTelemetry().getBatteryLevel() != null)) {
            return "Laptop";
        }
        return "Escritorio";
    }

    private DevicesResponseDTO mapToResponse(DeviceEntity device) {
        Instant lastSeen = device.getLastSeen() == null ? null : device.getLastSeen().toInstant();
        String status = resolveStatus(device.isOnline(), device.isBackground(), lastSeen, Instant.now());
        // isOnline sigue significando "alcanzable": también es true en segundo plano; status lo distingue.
        boolean online = !STATUS_OFFLINE.equals(status);

        DeviceTelemetryResponseDTO telemetry = device.getTelemetry() == null
                ? null
                : new DeviceTelemetryResponseDTO(
                        device.getTelemetry().getBatteryLevel(),
                        device.getTelemetry().getCpuUsagePercent(),
                        device.getTelemetry().getMemoryUsagePercent(),
                        device.getTelemetry().getFreeStorageMB(),
                        device.getTelemetry().getTotalStorageMB(),
                        device.getTelemetry().getTotalMemoryMB(),
                        device.getTelemetry().getNetworkType(),
                        device.getTelemetry().getWifiSsid(),
                        device.getTelemetry().getAudioVolumePercent(),
                        device.getTelemetry().getAudioMuted(),
                        device.getTelemetry().getWifiSsidSharingEnabled(),
                        device.getTelemetry().getLatitude(),
                        device.getTelemetry().getLongitude(),
                        device.getTelemetry().getLocationAccuracyMeters(),
                        device.getTelemetry().getLocationCapturedAt(),
                        device.getTelemetry().getLocationSharingEnabled(),
                        device.getTelemetry().getCapturedAt(),
                        device.getTelemetry().getBatteryCharging(),
                        device.getTelemetry().getBatteryMinutesLeft(),
                        device.getTelemetry().getCellularGeneration(),
                        device.getTelemetry().getCellularOperator(),
                        device.getTelemetry().getCellularSignalLevel());

        return new DevicesResponseDTO(
                device.getId(),
                device.getUser().getId(),
                device.getUser().getFirstName() + " " + device.getUser().getLastName(),
                getDeviceTypeName(device),
                device.getName(),
                device.getCustomName(),
                device.getHostname(),
                device.getOsName(),
                device.getOsVersion(),
                device.getIpAddress(),
                device.getMacAddress(),
                device.getBatteryLevel(),
                online,
                lastSeen == null ? null : DateTimeFormatter.ISO_INSTANT.format(lastSeen),
                status,
                telemetry,
                device.isRemoteAccessEnabled());
    }
}
