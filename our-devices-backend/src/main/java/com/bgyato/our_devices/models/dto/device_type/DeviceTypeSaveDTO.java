package com.bgyato.our_devices.models.dto.device_type;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class DeviceTypeSaveDTO {
    @NotBlank(message = "El nombre del tipo es obligatorio.")
    @Size(max = 100, message = "El nombre no puede superar 100 caracteres.")
    private String name;
    @Size(max = 255, message = "La descripción no puede superar 255 caracteres.")
    private String description;
}
