package com.bgyato.our_devices.filter;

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
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String INVALID_TOKEN_MESSAGE = "Tu sesión no es válida o expiró. Inicia sesión de nuevo.";

    private final JwtServiceImpl jwtServiceImpl;
    private final UserDetailsService userDetailsService;
    private final SecurityErrorResponder errorResponder;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain) throws ServletException, IOException {
        final String token = getTokenFromRequest(request);

        if (token == null || SecurityContextHolder.getContext().getAuthentication() != null) {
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
        } catch (JwtTokenErrorException | UsernameNotFoundException e) {
            // Token mal formado, con firma inválida, expirado o de un usuario que ya no existe.
            SecurityContextHolder.clearContext();
            errorResponder.write(response, HttpStatus.UNAUTHORIZED, SecurityErrorResponder.CODE_UNAUTHORIZED,
                    INVALID_TOKEN_MESSAGE, e.getClass().getSimpleName());
            return;
        }

        filterChain.doFilter(request, response);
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
