package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceTelemetryEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IAlertSettingsRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientResponseException;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/**
 * Revisa periódicamente los dispositivos de quienes activaron alertas y envía un solo mensaje
 * por usuario con todo lo nuevo. Los datos se leen en una transacción corta y los envíos
 * (SMTP/HTTP) ocurren fuera de ella para no bloquear los heartbeats.
 */
@Slf4j
@Service
public class AlertMonitor {

    private final IAlertSettingsRepository settingsRepository;
    private final IUserRepository userRepository;
    private final IDeviceRepository deviceRepository;
    private final List<AlertChannel> channels;
    private final TransactionTemplate readOnly;
    private final DateTimeFormatter dateFormat;

    public AlertMonitor(IAlertSettingsRepository settingsRepository,
                        IUserRepository userRepository,
                        IDeviceRepository deviceRepository,
                        List<AlertChannel> channels,
                        PlatformTransactionManager transactionManager,
                        @Value("${app.alerts.zone:America/Bogota}") String zone) {
        this.settingsRepository = settingsRepository;
        this.userRepository = userRepository;
        this.deviceRepository = deviceRepository;
        this.channels = channels;
        this.readOnly = new TransactionTemplate(transactionManager);
        this.readOnly.setReadOnly(true);
        this.dateFormat = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm").withZone(ZoneId.of(zone));
    }

    @Scheduled(fixedDelayString = "${app.alerts.check-interval:PT5M}",
            initialDelayString = "${app.alerts.initial-delay:PT1M}")
    public void scheduledCheck() {
        check(Instant.now());
    }

    public void check(Instant now) {
        if (channels.stream().noneMatch(AlertChannel::available)) {
            return; // sin correo ni Telegram configurados no hay a dónde avisar
        }
        for (AlertSettingsEntity settings : settingsRepository.findWithAnyRuleEnabled()) {
            try {
                checkUser(settings, now);
            } catch (RuntimeException exception) {
                log.warn("No se pudieron revisar las alertas del usuario {}: {}",
                        settings.getUserId(), describe(exception));
            }
        }
    }

    private void checkUser(AlertSettingsEntity settings, Instant now) {
        UserEntity user = userRepository.findByIdAndIsDeletedFalse(settings.getUserId()).orElse(null);
        if (user == null) {
            return;
        }
        List<AlertRules.DeviceState> devices = readOnly.execute(status ->
                deviceRepository.findByUserIdAndIsDeletedFalse(user.getId()).stream()
                        .map(AlertMonitor::toState)
                        .toList());
        if (devices == null || devices.isEmpty()) {
            return;
        }

        List<String> offlineIds = new ArrayList<>();
        List<String> lowBatteryIds = new ArrayList<>();
        List<String> rearmIds = new ArrayList<>();
        List<AlertMessage> alerts = new ArrayList<>();
        for (AlertRules.DeviceState device : devices) {
            AlertRules.Decision decision = AlertRules.decide(settings, device, now);
            if (decision.rearmLowBattery()) rearmIds.add(device.id());
            if (decision.notifyOffline()) {
                offlineIds.add(device.id());
                alerts.add(offlineMessage(device, now));
            }
            if (decision.notifyLowBattery()) {
                lowBatteryIds.add(device.id());
                alerts.add(lowBatteryMessage(device));
            }
        }
        if (!rearmIds.isEmpty()) {
            deviceRepository.markLowBatteryAlertSent(rearmIds, null);
        }
        if (alerts.isEmpty()) {
            return;
        }

        List<AlertChannel> targets = channels.stream().filter(c -> c.enabledFor(settings, user)).toList();
        // Si nada llegó, no se marca: se reintenta en la próxima revisión.
        if (deliver(targets, settings, user, combine(alerts))) {
            if (!offlineIds.isEmpty()) deviceRepository.markOfflineAlertSent(offlineIds, now);
            if (!lowBatteryIds.isEmpty()) deviceRepository.markLowBatteryAlertSent(lowBatteryIds, now);
        }
    }

    /** Envía por cada medio; verdadero si al menos uno lo entregó. */
    boolean deliver(List<AlertChannel> targets, AlertSettingsEntity settings, UserEntity user, AlertMessage message) {
        boolean delivered = false;
        for (AlertChannel channel : targets) {
            try {
                channel.send(settings, user, message);
                delivered = true;
            } catch (RuntimeException exception) {
                log.warn("No se pudo enviar la alerta por {} al usuario {}: {}",
                        channel.name(), user.getId(), describe(exception));
            }
        }
        return delivered;
    }

    /** Sin el mensaje completo: el de Telegram incluye la URL con el token del bot. */
    static String describe(RuntimeException exception) {
        if (exception instanceof RestClientResponseException response) {
            return "HTTP " + response.getStatusCode().value();
        }
        return exception.getClass().getSimpleName();
    }

    static AlertRules.DeviceState toState(DeviceEntity device) {
        DeviceTelemetryEntity telemetry = device.getTelemetry();
        Integer battery = telemetry != null && telemetry.getBatteryLevel() != null
                ? telemetry.getBatteryLevel() : device.getBatteryLevel();
        return new AlertRules.DeviceState(
                device.getId(),
                displayName(device),
                device.getLastSeen() == null ? null : device.getLastSeen().toInstant(),
                battery,
                telemetry == null ? null : telemetry.getBatteryCharging(),
                device.isAlertsMuted(),
                device.getOfflineAlertSentAt(),
                device.getLowBatteryAlertSentAt());
    }

    static String displayName(DeviceEntity device) {
        return Stream.of(device.getCustomName(), device.getName(), device.getHostname())
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse("Dispositivo");
    }

    AlertMessage offlineMessage(AlertRules.DeviceState device, Instant now) {
        Duration silence = Duration.between(device.lastSeen(), now);
        String elapsed = silence.toHours() >= 48 ? silence.toDays() + " días" : silence.toHours() + " h";
        return new AlertMessage(
                "OurDevices: «" + device.displayName() + "» sin reportar",
                "«" + device.displayName() + "» no reporta desde hace " + elapsed
                        + " (último reporte: " + dateFormat.format(device.lastSeen()) + ").");
    }

    static AlertMessage lowBatteryMessage(AlertRules.DeviceState device) {
        return new AlertMessage(
                "OurDevices: batería baja en «" + device.displayName() + "»",
                "«" + device.displayName() + "» tiene " + device.battery() + " % de batería y no está cargando.");
    }

    static AlertMessage combine(List<AlertMessage> alerts) {
        if (alerts.size() == 1) {
            return alerts.get(0);
        }
        StringBuilder text = new StringBuilder("Tienes ").append(alerts.size()).append(" alertas nuevas:");
        alerts.forEach(alert -> text.append("\n• ").append(alert.text()));
        return new AlertMessage("OurDevices: " + alerts.size() + " alertas de tus dispositivos", text.toString());
    }
}
