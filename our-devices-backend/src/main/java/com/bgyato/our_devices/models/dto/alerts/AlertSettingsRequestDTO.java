package com.bgyato.our_devices.models.dto.alerts;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;

public record AlertSettingsRequestDTO(
        boolean offlineEnabled,
        @Min(value = 1, message = "El tiempo sin reportar debe ser de al menos 1 hora.")
        @Max(value = 168, message = "El tiempo sin reportar no puede superar 168 horas (7 días).")
        int offlineHours,
        boolean lowBatteryEnabled,
        @Min(value = 5, message = "El umbral de batería debe ser de al menos 5 %.")
        @Max(value = 50, message = "El umbral de batería no puede superar el 50 %.")
        int lowBatteryPercent,
        boolean emailEnabled,
        @Pattern(regexp = "^$|^-?\\d{1,20}$", message = "El chat ID de Telegram es un número (p. ej. 123456789).")
        String telegramChatId) {
}
