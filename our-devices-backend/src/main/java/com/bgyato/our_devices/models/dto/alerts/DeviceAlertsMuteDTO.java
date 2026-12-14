package com.bgyato.our_devices.models.dto.alerts;

import jakarta.validation.constraints.NotNull;

public record DeviceAlertsMuteDTO(@NotNull(message = "Indica si las alertas quedan silenciadas.") Boolean muted) {
}
