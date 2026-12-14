package com.bgyato.our_devices.services.interfaces;

import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * La cuenta (nombre, correo, contraseña, registro) se administra en Cuenta bgyato;
 * aquí solo se crea/vincula el usuario local y se sincroniza su perfil.
 */
public interface IUserService {

    /** Usuario autenticado identificado por su id local (el principal de Spring Security). */
    UsersResponseDTO getCurrentUser(String userId);

    /** Crea o vincula la cuenta local del {@code sub} OIDC y sincroniza su perfil con userinfo. */
    UsersResponseDTO getCurrentUser(Jwt jwt);
}
