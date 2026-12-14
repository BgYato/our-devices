package com.bgyato.our_devices.models.dto.alerts;

import java.util.List;

public record AlertSettingsResponseDTO(
        boolean offlineEnabled,
        int offlineHours,
        boolean lowBatteryEnabled,
        int lowBatteryPercent,
        boolean emailEnabled,
        String telegramChatId,
        /** Correo de la cuenta, a donde llegan las alertas por correo. */
        String email,
        /** Medios que el servidor tiene configurados. */
        boolean emailAvailable,
        boolean telegramAvailable,
        String telegramBotUsername,
        List<Device> devices) {

    public record Device(String id, String name, boolean muted) {
    }
}
