package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AlertRulesTest {

    private static final Instant NOW = Instant.parse("2026-12-14T15:00:00Z");
    private final AlertSettingsEntity settings = AlertSettingsEntity.builder()
            .userId("u1").offlineEnabled(true).offlineHours(6)
            .lowBatteryEnabled(true).lowBatteryPercent(15).build();

    private static AlertRules.DeviceState device(Duration silence, Integer battery, Boolean charging,
                                                 Instant offlineSent, Instant lowSent) {
        return new AlertRules.DeviceState("d1", "Laptop", NOW.minus(silence), battery, charging, false,
                offlineSent, lowSent);
    }

    @Test
    void offlineFiresAfterThresholdOncePerEpisode() {
        assertFalse(AlertRules.decide(settings, device(Duration.ofHours(5), null, null, null, null), NOW).notifyOffline());
        assertTrue(AlertRules.decide(settings, device(Duration.ofHours(6), null, null, null, null), NOW).notifyOffline());

        // Ya avisado después del último reporte: no se repite.
        Instant alerted = NOW.minus(Duration.ofMinutes(30));
        assertFalse(AlertRules.decide(settings, device(Duration.ofHours(7), null, null, alerted, null), NOW).notifyOffline());

        // Volvió a reportar (lastSeen posterior al aviso) y otra vez lleva 6 h callado: nuevo episodio.
        Instant oldAlert = NOW.minus(Duration.ofHours(20));
        assertTrue(AlertRules.decide(settings, device(Duration.ofHours(6), null, null, oldAlert, null), NOW).notifyOffline());
    }

    @Test
    void abandonedDevicesAndMutedDevicesDoNotAlert() {
        assertFalse(AlertRules.decide(settings, device(Duration.ofDays(8), null, null, null, null), NOW).notifyOffline());

        AlertRules.DeviceState muted = new AlertRules.DeviceState("d1", "Laptop", NOW.minus(Duration.ofHours(7)),
                5, false, true, null, null);
        assertFalse(AlertRules.decide(settings, muted, NOW).notifies());
    }

    @Test
    void lowBatteryOnlyWhenKnownNotChargingAndFresh() {
        assertTrue(AlertRules.decide(settings, device(Duration.ofMinutes(5), 15, false, null, null), NOW).notifyLowBattery());
        assertFalse(AlertRules.decide(settings, device(Duration.ofMinutes(5), 16, false, null, null), NOW).notifyLowBattery());
        assertFalse(AlertRules.decide(settings, device(Duration.ofMinutes(5), 10, true, null, null), NOW).notifyLowBattery());
        // Sin dato de carga (PC sin batería o agente antiguo): no se asume que no carga.
        assertFalse(AlertRules.decide(settings, device(Duration.ofMinutes(5), 10, null, null, null), NOW).notifyLowBattery());
        // Dato viejo: el nivel ya no dice nada del estado actual.
        assertFalse(AlertRules.decide(settings, device(Duration.ofHours(2), 10, false, null, null), NOW).notifyLowBattery());
    }

    @Test
    void lowBatteryRearmsWhenChargingOrClearlyRecovered() {
        Instant sent = NOW.minus(Duration.ofHours(1));
        AlertRules.Decision stillLow = AlertRules.decide(settings, device(Duration.ofMinutes(1), 12, false, null, sent), NOW);
        assertFalse(stillLow.notifyLowBattery());
        assertFalse(stillLow.rearmLowBattery());

        // Oscila justo encima del umbral: sigue sin rearmar (margen de 5 puntos).
        assertFalse(AlertRules.decide(settings, device(Duration.ofMinutes(1), 20, false, null, sent), NOW).rearmLowBattery());
        assertTrue(AlertRules.decide(settings, device(Duration.ofMinutes(1), 21, false, null, sent), NOW).rearmLowBattery());
        assertTrue(AlertRules.decide(settings, device(Duration.ofMinutes(1), 12, true, null, sent), NOW).rearmLowBattery());
    }

    @Test
    void disabledRulesNeverFire() {
        AlertSettingsEntity off = AlertSettingsEntity.builder().userId("u1").build();
        assertFalse(AlertRules.decide(off, device(Duration.ofHours(10), 5, false, null, null), NOW).notifies());
    }
}
