package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.services.interfaces.IUserService;
import lombok.AllArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Datos del usuario autenticado. El perfil (nombre, correo, contraseña) se edita en Cuenta bgyato;
 * cada consulta con un token OIDC lo sincroniza con userinfo.
 */
@RestController
@RequestMapping("/users")
@AllArgsConstructor
public class UserController {

    private final IUserService userService;

    @GetMapping("/me")
    public ResponseEntity<UsersResponseDTO> getCurrentUser(Authentication authentication) {
        if (authentication.getCredentials() instanceof Jwt jwt) {
            return ResponseEntity.ok(userService.getCurrentUser(jwt));
        }
        if (authentication.getPrincipal() instanceof UserDetails user) {
            return ResponseEntity.ok(userService.getCurrentUser(user.getUsername()));
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No se reconoce la sesión autenticada.");
    }
}
