package com.bgyato.our_devices.security;

import com.bgyato.our_devices.exceptions.ErrorInfo;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;

/**
 * Escribe errores de seguridad con el mismo formato JSON que {@code ExceptionGenericHandlerAdvice},
 * ya que los errores del filtro de seguridad no pasan por el {@code @RestControllerAdvice}.
 */
@Component
@RequiredArgsConstructor
public class SecurityErrorResponder {

    public static final String CODE_UNAUTHORIZED = "3001";
    public static final String CODE_FORBIDDEN = "3002";

    private final ObjectMapper objectMapper;

    public void write(HttpServletResponse response, HttpStatus status, String code,
                      String description, String exception) throws IOException {
        if (response.isCommitted()) {
            return;
        }
        ErrorInfo errorInfo = ErrorInfo.builder()
                .code(code)
                .timestamp(String.valueOf(LocalDateTime.now()))
                .description(description)
                .exception(exception)
                .build();

        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        if (status == HttpStatus.UNAUTHORIZED) {
            response.setHeader("WWW-Authenticate", "Bearer");
        }
        response.getWriter().write(objectMapper.writeValueAsString(errorInfo));
    }

    public AuthenticationEntryPoint authenticationEntryPoint() {
        return (request, response, ex) -> write(response, HttpStatus.UNAUTHORIZED, CODE_UNAUTHORIZED,
                "Debes iniciar sesión para acceder a este recurso.", ex.getClass().getSimpleName());
    }

    public AccessDeniedHandler accessDeniedHandler() {
        return (request, response, ex) -> write(response, HttpStatus.FORBIDDEN, CODE_FORBIDDEN,
                "No tienes permisos para realizar esta acción.", ex.getClass().getSimpleName());
    }
}
