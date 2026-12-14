package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.AuthRequest;
import com.bgyato.our_devices.models.dto.AuthResponse;
import com.bgyato.our_devices.services.impl.OidcBackchannelLogoutService;
import com.bgyato.our_devices.services.interfaces.IAuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/auth")
@RequiredArgsConstructor
public class AuthController {
    private final IAuthService authService;
    private final OidcBackchannelLogoutService backchannelLogoutService;

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody AuthRequest loginRequest,
                                              HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.OK).body(authService.login(loginRequest, clientIp(request)));
    }

    @PostMapping(value = "/backchannel-logout", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public ResponseEntity<Void> backchannelLogout(@RequestParam("logout_token") String logoutToken) {
        try {
            backchannelLogoutService.logout(logoutToken);
            return ResponseEntity.noContent().build();
        } catch (JwtException exception) {
            return ResponseEntity.badRequest().build();
        }
    }

    /**
     * nginx reemplaza X-Real-IP con la IP real del cliente (CF-Connecting-IP detrás de
     * Cloudflare). La API no se publica directamente, así que el encabezado es confiable.
     */
    private static String clientIp(HttpServletRequest request) {
        String realIp = request.getHeader("X-Real-IP");
        return StringUtils.hasText(realIp) ? realIp.trim() : request.getRemoteAddr();
    }
}
