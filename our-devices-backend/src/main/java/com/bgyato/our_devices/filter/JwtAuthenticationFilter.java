package com.bgyato.our_devices.filter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.bgyato.our_devices.exceptions.commons.JwtTokenErrorException;
import com.bgyato.our_devices.security.SecurityErrorResponder;
import com.bgyato.our_devices.services.impl.JwtServiceImpl;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    public static final String LEGACY_AUTHENTICATED_ATTRIBUTE = "ourDevicesLegacyJwtAuthenticated";
    private static final String INVALID_TOKEN_MESSAGE = "Tu sesión no es válida o expiró. Inicia sesión de nuevo.";

    private final JwtServiceImpl jwtServiceImpl;
    private final UserDetailsService userDetailsService;
    private final SecurityErrorResponder errorResponder;
    private final ObjectMapper objectMapper;

    @Value("${auth.oidc.issuer}")
    private String oidcIssuer;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain) throws ServletException, IOException {
        final String token = getTokenFromRequest(request);

        if (token == null || SecurityContextHolder.getContext().getAuthentication() != null) {
            filterChain.doFilter(request, response);
            return;
        }

        if (isOidcToken(token)) {
            filterChain.doFilter(request, response);
            return;
        }

        try {
            String email = jwtServiceImpl.getEmailFromToken(token);
            if (email == null) {
                throw new JwtTokenErrorException("El token no contiene el correo del usuario.");
            }

            UserDetails userDetails = userDetailsService.loadUserByUsername(email);
            if (!jwtServiceImpl.isTokenValid(token, userDetails)) {
                throw new JwtTokenErrorException("El token no corresponde al usuario.");
            }

            UsernamePasswordAuthenticationToken authToken =
                    new UsernamePasswordAuthenticationToken(userDetails, null, userDetails.getAuthorities());
            authToken.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
            SecurityContextHolder.getContext().setAuthentication(authToken);
            request.setAttribute(LEGACY_AUTHENTICATED_ATTRIBUTE, true);
        } catch (JwtTokenErrorException | UsernameNotFoundException e) {
            // Token mal formado, con firma inválida, expirado o de un usuario que ya no existe.
            SecurityContextHolder.clearContext();
            errorResponder.write(response, HttpStatus.UNAUTHORIZED, SecurityErrorResponder.CODE_UNAUTHORIZED,
                    INVALID_TOKEN_MESSAGE, e.getClass().getSimpleName());
            return;
        }

        filterChain.doFilter(request, response);
    }

    private boolean isOidcToken(String token) {
        if (!StringUtils.hasText(oidcIssuer)) {
            return false;
        }
        String[] parts = token.split("\\.");
        if (parts.length != 3) {
            return false;
        }
        try {
            byte[] payload = Base64.getUrlDecoder().decode(parts[1]);
            JsonNode claims = objectMapper.readTree(new String(payload, StandardCharsets.UTF_8));
            String issuer = claims.path("iss").asText();
            return issuer.equals(oidcIssuer.replaceAll("/+$", ""));
        } catch (IllegalArgumentException | IOException exception) {
            return false;
        }
    }

    /**
     * Las rutas públicas no validan el token: un token viejo guardado en el cliente
     * no debe impedir iniciar sesión ni registrarse.
     */
    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getServletPath();
        return path.startsWith("/auth/")
                || ("POST".equalsIgnoreCase(request.getMethod()) && "/users".equals(path));
    }

    private String getTokenFromRequest(HttpServletRequest request) {
        final String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);

        if (StringUtils.hasText(authHeader) && authHeader.startsWith("Bearer ")) {
            return authHeader.substring(7).trim();
        }

        return null;
    }
}
