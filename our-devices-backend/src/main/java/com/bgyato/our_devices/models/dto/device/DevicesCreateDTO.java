package com.bgyato.our_devices.models.dto.device;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class DevicesCreateDTO {
    @Size(max = 64, message = "El id del tipo no puede superar 64 caracteres.")
    private String deviceTypeId;
    @Size(max = 100, message = "El tipo de dispositivo no puede superar 100 caracteres.")
    private String deviceTypeName;
    @NotBlank(message = "El nombre del dispositivo es obligatorio.")
    @Size(max = 255, message = "El nombre no puede superar 255 caracteres.")
    private String name;
    @Size(max = 255, message = "El alias no puede superar 255 caracteres.")
    private String customName;
    @Size(max = 255, message = "El hostname no puede superar 255 caracteres.")
    private String hostname;
    @Size(max = 255, message = "El sistema operativo no puede superar 255 caracteres.")
    private String osName;
    @Size(max = 255, message = "La versión del sistema no puede superar 255 caracteres.")
    private String osVersion;
    @Size(max = 45, message = "La IP no puede superar 45 caracteres.")
    private String ipAddress;
    @Size(max = 64, message = "La MAC no puede superar 64 caracteres.")
    private String macAddress;
}
