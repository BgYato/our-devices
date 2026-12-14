package com.bgyato.our_devices.models.dto.device;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Actualización parcial: los campos nulos no se modifican. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DevicesUpdateDTO {
    @Pattern(regexp = "(?s).*\\S.*", message = "El nombre no puede estar vacío.")
    @Size(max = 255, message = "El nombre no puede superar 255 caracteres.")
    private String name;
    @Size(max = 255, message = "El alias no puede superar 255 caracteres.")
    private String customName;
    @Size(max = 64, message = "El id del tipo no puede superar 64 caracteres.")
    private String deviceTypeId;
    @Size(max = 100, message = "El tipo de dispositivo no puede superar 100 caracteres.")
    private String deviceTypeName;
}
