package com.bgyato.our_devices.filter;

import com.bgyato.our_devices.security.DeviceAgentTokenService;
import com.bgyato.our_devices.security.DeviceAgentTokenService.AgentIdentity;
import com.bgyato.our_devices.security.SecurityErrorResponder;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

/**
 * Autentica al agente de escritorio con {@code Authorization: Device <credencial>}.
 *
 * <p>La credencial actúa en nombre del dueño del equipo, pero solo para reportar el estado de
 * ese mismo equipo: heartbeat, desconexión y consultar el propio dispositivo. Cualquier otra
 * ruta (cuenta, otros dispositivos, emitir credenciales) responde 403.</p>
 */
@Component
@RequiredArgsConstructor
public class DeviceTokenAuthenticationFilter extends OncePerRequestFilter {

    public static final String SCHEME = "Device ";
    public static final String AGENT_ROLE = "ROLE_DEVICE_AGENT";

    private static final String INVALID_TOKEN_MESSAGE =
            "La credencial de este equipo no es válida. Inicia sesión de nuevo en el agente.";
    private static final String FORBIDDEN_MESSAGE =
            "La credencial del equipo solo permite reportar su propio estado.";

    private final DeviceAgentTokenService tokenService;
    private final UserDetailsService userDetailsService;
    private final SecurityErrorResponder errorResponder;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        return header == null || !header.startsWith(SCHEME);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String token = request.getHeader(HttpHeaders.AUTHORIZATION).substring(SCHEME.length()).trim();
        Optional<AgentIdentity> identity = tokenService.authenticate(token);
        if (identity.isEmpty()) {
            reject(response, HttpStatus.UNAUTHORIZED, SecurityErrorResponder.CODE_UNAUTHORIZED, INVALID_TOKEN_MESSAGE);
            return;
        }
        if (!isAllowed(request, identity.get().deviceId())) {
            reject(response, HttpStatus.FORBIDDEN, SecurityErrorResponder.CODE_FORBIDDEN, FORBIDDEN_MESSAGE);
            return;
        }

        UserDetails owner;
        try {
            owner = userDetailsService.loadUserByUsername(identity.get().ownerEmail());
        } catch (UsernameNotFoundException e) {
            reject(response, HttpStatus.UNAUTHORIZED, SecurityErrorResponder.CODE_UNAUTHORIZED, INVALID_TOKEN_MESSAGE);
            return;
        }

        // Solo el rol de agente: aunque el dueño sea ADMIN, la credencial no hereda permisos.
        var authentication = new UsernamePasswordAuthenticationToken(
                owner, null, List.of(new SimpleGrantedAuthority(AGENT_ROLE)));
        authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        filterChain.doFilter(request, response);
    }

    static boolean isAllowed(HttpServletRequest request, String deviceId) {
        String method = request.getMethod();
        String path = request.getServletPath();
        String devicePath = "/devices/" + deviceId;
        return ("POST".equals(method) && (path.equals(devicePath + "/heartbeat") || path.equals(devicePath + "/disconnect")))
                || ("GET".equals(method) && path.equals(devicePath));
    }

    private void reject(HttpServletResponse response, HttpStatus status, String code, String message) throws IOException {
        SecurityContextHolder.clearContext();
        errorResponder.write(response, status, code, message, "DeviceTokenException");
    }
}
