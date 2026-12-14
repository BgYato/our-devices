package com.bgyato.our_devices.models.entities;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/** Preferencias de alertas de un usuario. Sin fila = alertas apagadas. */
@Entity
@Table(name = "alert_settings")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AlertSettingsEntity {

    public static final int DEFAULT_OFFLINE_HOURS = 6;
    public static final int DEFAULT_LOW_BATTERY_PERCENT = 15;

    @Id
    @Column(name = "user_id")
    private String userId;

    @Builder.Default
    @Column(name = "offline_enabled", nullable = false)
    private boolean offlineEnabled = false;

    @Builder.Default
    @Column(name = "offline_hours", nullable = false)
    private int offlineHours = DEFAULT_OFFLINE_HOURS;

    @Builder.Default
    @Column(name = "low_battery_enabled", nullable = false)
    private boolean lowBatteryEnabled = false;

    @Builder.Default
    @Column(name = "low_battery_percent", nullable = false)
    private int lowBatteryPercent = DEFAULT_LOW_BATTERY_PERCENT;

    @Builder.Default
    @Column(name = "email_enabled", nullable = false)
    private boolean emailEnabled = true;

    @Column(name = "telegram_chat_id", length = 32)
    private String telegramChatId;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
