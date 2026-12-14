package com.bgyato.our_devices.models.dto.device;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class DeviceHeartbeatDTO {
    private String ipAddress;

    @Min(0)
    @Max(100)
    private Integer batteryLevel;

    /** null si el equipo no tiene batería o el sistema no lo informa. */
    private Boolean batteryCharging;

    /** Minutos de batería que estima el sistema; solo al descargar. */
    @PositiveOrZero
    private Integer batteryMinutesLeft;

    @Min(0)
    @Max(100)
    private Double cpuUsagePercent;

    @Min(0)
    @Max(100)
    private Double memoryUsagePercent;

    @PositiveOrZero
    private Long freeStorageMB;

    @PositiveOrZero
    private Long totalStorageMB;

    @PositiveOrZero
    private Long totalMemoryMB;

    @Size(max = 32)
    private String networkType;

    @Size(max = 128)
    private String wifiSsid;

    @Min(0)
    @Max(100)
    private Integer audioVolumePercent;

    private Boolean audioMuted;

    private Boolean wifiSsidSharingEnabled;

    @DecimalMin("-90.0")
    @DecimalMax("90.0")
    private Double latitude;

    @DecimalMin("-180.0")
    @DecimalMax("180.0")
    private Double longitude;

    @PositiveOrZero
    private Double locationAccuracyMeters;

    private Boolean locationSharingEnabled;

    /** El dueño activó el acceso remoto en este equipo (y el agente está instalado). null = el cliente no lo maneja. */
    private Boolean remoteAccessEnabled;

    /** ID de RustDesk, sin espacios. Solo se guarda con remoteAccessEnabled=true. */
    // Empieza por letra o número: los clientes lo pasan a la línea de comandos de RustDesk.
    @Pattern(regexp = "^[A-Za-z0-9][A-Za-z0-9_-]{5,31}$", message = "El ID de RustDesk no es válido.")
    private String rustdeskId;

    /**
     * true cuando el reporte sale de una tarea en segundo plano del móvil. Es un reporte ligero:
     * solo batería, tipo de red y ubicación; el resto de métricas guardadas se conserva.
     */
    private Boolean background;

    @AssertTrue(message = "La latitud y la longitud deben enviarse juntas.")
    public boolean isLocationCoordinatesValid() {
        return (latitude == null) == (longitude == null);
    }
}
