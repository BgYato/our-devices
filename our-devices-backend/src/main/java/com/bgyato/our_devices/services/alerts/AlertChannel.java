package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import com.bgyato.our_devices.models.entities.UserEntity;

/** Un medio de entrega de alertas (correo, Telegram…). */
public interface AlertChannel {

    /** Nombre estable para la API y los registros: {@code email}, {@code telegram}. */
    String name();

    /** El servidor tiene configurado este medio. */
    boolean available();

    /** El usuario lo activó y tiene a dónde recibirlo. */
    boolean enabledFor(AlertSettingsEntity settings, UserEntity user);

    /** Lanza una excepción si no se pudo entregar. */
    void send(AlertSettingsEntity settings, UserEntity user, AlertMessage message);
}
