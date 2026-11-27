package com.bgyato.our_devices.services.interfaces;

import com.bgyato.our_devices.models.dto.AuthRequest;
import com.bgyato.our_devices.models.dto.AuthResponse;

public interface IAuthService {
    /**
     * @param clientIp IP del cliente, usada para limitar intentos fallidos.
     */
    AuthResponse login(AuthRequest loginRequest, String clientIp);
}
