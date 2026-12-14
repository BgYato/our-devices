package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.dto.alerts.AlertSettingsRequestDTO;
import com.bgyato.our_devices.models.dto.alerts.AlertSettingsResponseDTO;
import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IAlertSettingsRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Preferencias de alertas del usuario autenticado (identificado por su correo). */
@Service
public class AlertSettingsService {

    static final Duration TEST_COOLDOWN = Duration.ofSeconds(30);

    private final IAlertSettingsRepository settingsRepository;
    private final IUserRepository userRepository;
    private final IDeviceRepository deviceRepository;
    private final List<AlertChannel> channels;
    private final AlertMonitor monitor;
    private final String telegramBotUsername;
    private final Clock clock;
    private final Map<String, Instant> lastTest = new ConcurrentHashMap<>();

    @Autowired
    public AlertSettingsService(IAlertSettingsRepository settingsRepository,
                                IUserRepository userRepository,
                                IDeviceRepository deviceRepository,
                                List<AlertChannel> channels,
                                AlertMonitor monitor,
                                @Value("${app.alerts.telegram.bot-username:}") String telegramBotUsername) {
        this(settingsRepository, userRepository, deviceRepository, channels, monitor, telegramBotUsername,
                Clock.systemUTC());
    }

    AlertSettingsService(IAlertSettingsRepository settingsRepository, IUserRepository userRepository,
                         IDeviceRepository deviceRepository, List<AlertChannel> channels, AlertMonitor monitor,
                         String telegramBotUsername, Clock clock) {
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.deviceRepository = deviceRepository;
        this.channels = channels;
        this.monitor = monitor;
        this.telegramBotUsername = telegramBotUsername.replaceFirst("^@", "");
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public AlertSettingsResponseDTO get(String userId) {
        UserEntity user = findUser(userId);
        return toResponse(user, settingsOf(user));
    }

    @Transactional
    public AlertSettingsResponseDTO update(String userId, AlertSettingsRequestDTO request) {
        UserEntity user = findUser(userId);
        AlertSettingsEntity settings = settingsOf(user);
        settings.setOfflineEnabled(request.offlineEnabled());
        settings.setOfflineHours(request.offlineHours());
        settings.setLowBatteryEnabled(request.lowBatteryEnabled());
        settings.setLowBatteryPercent(request.lowBatteryPercent());
        settings.setEmailEnabled(request.emailEnabled());
        settings.setTelegramChatId(StringUtils.hasText(request.telegramChatId())
                ? request.telegramChatId().trim() : null);
        settings.setUpdatedAt(clock.instant());
        return toResponse(user, settingsRepository.save(settings));
    }

    @Transactional
    public void setDeviceMuted(String userId, String deviceId, boolean muted) {
        UserEntity user = findUser(userId);
        DeviceEntity device = deviceRepository.findByIdAndIsDeletedFalse(deviceId)
                .filter(candidate -> candidate.getUser().getId().equals(user.getId()))
                .orElseThrow(() -> new EntityNotFoundException("El dispositivo no existe."));
        device.setAlertsMuted(muted);
        deviceRepository.save(device);
    }

    /**
     * Envía un mensaje de prueba por cada medio activo con la configuración guardada.
     * Resultado por medio: {@code sent}, {@code failed}, {@code disabled} o {@code unavailable}.
     */
    public Map<String, String> sendTest(String userId) {
        UserEntity user = findUser(userId);
        Instant now = clock.instant();
        Instant previous = lastTest.get(user.getId());
        if (previous != null && previous.plus(TEST_COOLDOWN).isAfter(now)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Espera unos segundos antes de enviar otra prueba.");
        }
        lastTest.put(user.getId(), now);

        AlertSettingsEntity settings = settingsOf(user);
        AlertMessage message = new AlertMessage("OurDevices: alerta de prueba",
                "Esta es una alerta de prueba de OurDevices. Si la recibes, este medio funciona.");
        Map<String, String> result = new LinkedHashMap<>();
        for (AlertChannel channel : channels) {
            if (!channel.available()) {
                result.put(channel.name(), "unavailable");
            } else if (!channel.enabledFor(settings, user)) {
                result.put(channel.name(), "disabled");
            } else {
                result.put(channel.name(),
                        monitor.deliver(List.of(channel), settings, user, message) ? "sent" : "failed");
            }
        }
        return result;
    }

    private UserEntity findUser(String userId) {
        return userRepository.findByIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new EntityNotFoundException("No se encontró al usuario."));
    }

    private AlertSettingsEntity settingsOf(UserEntity user) {
        return settingsRepository.findById(user.getId())
                .orElseGet(() -> AlertSettingsEntity.builder().userId(user.getId()).build());
    }

    private AlertSettingsResponseDTO toResponse(UserEntity user, AlertSettingsEntity settings) {
        List<AlertSettingsResponseDTO.Device> devices = deviceRepository.findByUserIdAndIsDeletedFalse(user.getId())
                .stream()
                .map(device -> new AlertSettingsResponseDTO.Device(
                        device.getId(), AlertMonitor.displayName(device), device.isAlertsMuted()))
                .sorted(Comparator.comparing(AlertSettingsResponseDTO.Device::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
        return new AlertSettingsResponseDTO(
                settings.isOfflineEnabled(),
                settings.getOfflineHours(),
                settings.isLowBatteryEnabled(),
                settings.getLowBatteryPercent(),
                settings.isEmailEnabled(),
                settings.getTelegramChatId(),
                user.getEmail(),
                isAvailable("email"),
                isAvailable("telegram"),
                StringUtils.hasText(telegramBotUsername) ? telegramBotUsername : null,
                devices);
    }

    private boolean isAvailable(String name) {
        return channels.stream().anyMatch(channel -> channel.name().equals(name) && channel.available());
    }
}
