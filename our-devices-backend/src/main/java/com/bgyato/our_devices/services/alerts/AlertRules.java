package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;

import java.time.Duration;
import java.time.Instant;

/**
 * Cuándo avisar. Una alerta por episodio:
 * <ul>
 *   <li><b>Sin reportar</b>: el dispositivo lleva {@code offlineHours} sin enviar nada. Se vuelve
 *       a avisar solo después de que reporte otra vez (lastSeen posterior al aviso). Los equipos
 *       que llevan más de {@link #ABANDONED_AFTER} callados no avisan: al activar las alertas no
 *       llega un aviso por cada equipo olvidado.</li>
 *   <li><b>Batería baja</b>: nivel ≤ umbral, el equipo dice que <i>no</i> está cargando y el dato
 *       es reciente ({@link #FRESH_BATTERY}). Se rearma al cargar o al superar umbral + {@link #RECOVERY_MARGIN}
 *       puntos, para no repetir el aviso si el nivel oscila alrededor del umbral.</li>
 * </ul>
 */
public final class AlertRules {

    static final Duration ABANDONED_AFTER = Duration.ofDays(7);
    static final Duration FRESH_BATTERY = Duration.ofHours(1);
    static final int RECOVERY_MARGIN = 5;

    private AlertRules() {
    }

    /** Lo que importa de un dispositivo para decidir. {@code battery}/{@code charging} pueden faltar. */
    public record DeviceState(
            String id,
            String displayName,
            Instant lastSeen,
            Integer battery,
            Boolean charging,
            boolean muted,
            Instant offlineAlertSentAt,
            Instant lowBatteryAlertSentAt) {
    }

    public record Decision(boolean notifyOffline, boolean notifyLowBattery, boolean rearmLowBattery) {
        public boolean notifies() {
            return notifyOffline || notifyLowBattery;
        }
    }

    public static Decision decide(AlertSettingsEntity settings, DeviceState device, Instant now) {
        boolean rearmLowBattery = device.lowBatteryAlertSentAt() != null && device.battery() != null
                && (Boolean.TRUE.equals(device.charging())
                || device.battery() > settings.getLowBatteryPercent() + RECOVERY_MARGIN);
        if (device.muted() || device.lastSeen() == null) {
            return new Decision(false, false, rearmLowBattery);
        }

        Duration silence = Duration.between(device.lastSeen(), now);
        boolean notifyOffline = settings.isOfflineEnabled()
                && silence.compareTo(Duration.ofHours(settings.getOfflineHours())) >= 0
                && silence.compareTo(Duration.ofHours(settings.getOfflineHours()).plus(ABANDONED_AFTER)) < 0
                && (device.offlineAlertSentAt() == null || device.offlineAlertSentAt().isBefore(device.lastSeen()));

        boolean notifyLowBattery = settings.isLowBatteryEnabled()
                && !rearmLowBattery
                && device.lowBatteryAlertSentAt() == null
                && device.battery() != null
                && Boolean.FALSE.equals(device.charging())
                && device.battery() <= settings.getLowBatteryPercent()
                && silence.compareTo(FRESH_BATTERY) <= 0;

        return new Decision(notifyOffline, notifyLowBattery, rearmLowBattery);
    }
}
