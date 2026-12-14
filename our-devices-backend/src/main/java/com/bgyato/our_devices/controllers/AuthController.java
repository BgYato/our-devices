package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.services.impl.OidcBackchannelLogoutService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** El inicio de sesión es de Cuenta bgyato (OIDC); aquí solo se recibe su aviso de cierre de sesión. */
@RestController
@RequestMapping("/auth")
@RequiredArgsConstructor
public class AuthController {
    private final OidcBackchannelLogoutService backchannelLogoutService;

    @PostMapping(value = "/backchannel-logout", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public ResponseEntity<Void> backchannelLogout(@RequestParam("logout_token") String logoutToken) {
        try {
            backchannelLogoutService.logout(logoutToken);
            return ResponseEntity.noContent().build();
        } catch (JwtException exception) {
            return ResponseEntity.badRequest().build();
        }
    }
}
