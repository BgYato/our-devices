package com.bgyato.our_devices.exceptions.advice;

import com.bgyato.our_devices.exceptions.ErrorInfo;
import com.bgyato.our_devices.exceptions.commons.*;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.LocalDateTime;

@Slf4j
@RestControllerAdvice
public class ExceptionGenericHandlerAdvice {

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorInfo> handleValidationException(MethodArgumentNotValidException ex) {
        String description = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> error.getDefaultMessage())
                .findFirst()
                .orElse("Los datos enviados no son válidos.");
        return build(HttpStatus.BAD_REQUEST, "1001", description, ex);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorInfo> handleUnreadableBody(HttpMessageNotReadableException ex) {
        return build(HttpStatus.BAD_REQUEST, "1001", "El cuerpo de la petición no es válido.", ex);
    }

    @ExceptionHandler(JwtTokenErrorException.class)
    public ResponseEntity<ErrorInfo> jwtTokenErrorException(JwtTokenErrorException ex) {
        return build(HttpStatus.UNAUTHORIZED, "3001", ex.getMessage(), ex);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorInfo> handleAccessDenied(AccessDeniedException ex) {
        return build(HttpStatus.FORBIDDEN, "3002", "No tienes permisos para realizar esta acción.", ex);
    }

    @ExceptionHandler(EntityAlreadyExistsException.class)
    public ResponseEntity<ErrorInfo> handleEntityAlreadyExistsException(EntityAlreadyExistsException ex) {
        return build(HttpStatus.CONFLICT, "1002", ex.getMessage(), ex);
    }

    @ExceptionHandler(EntityNotFoundException.class)
    public ResponseEntity<ErrorInfo> handleEntityNotFoundException(EntityNotFoundException ex) {
        return build(HttpStatus.NOT_FOUND, "1003", ex.getMessage(), ex);
    }

    @ExceptionHandler(BadCredentialsException.class)
    public ResponseEntity<ErrorInfo> handleBadCredentialsException(BadCredentialsException ex) {
        return build(HttpStatus.UNAUTHORIZED, "1005", ex.getMessage(), ex);
    }

    @ExceptionHandler(UserIsNotValidatedException.class)
    public ResponseEntity<ErrorInfo> handleUserIsNotValidatedException(UserIsNotValidatedException ex) {
        return build(HttpStatus.CONFLICT, "1010", ex.getMessage(), ex);
    }

    @ExceptionHandler(TooEarlyException.class)
    public ResponseEntity<ErrorInfo> handleTooEarlyException(TooEarlyException ex) {
        return build(HttpStatus.TOO_EARLY, "1012", ex.getMessage(), ex);
    }

    @ExceptionHandler(TooManyRequestsException.class)
    public ResponseEntity<ErrorInfo> handleTooManyRequests(TooManyRequestsException ex) {
        ResponseEntity<ErrorInfo> body = build(HttpStatus.TOO_MANY_REQUESTS, "1014", ex.getMessage(), ex);
        return ResponseEntity.status(body.getStatusCode())
                .header("Retry-After", String.valueOf(ex.getRetryAfterSeconds()))
                .body(body.getBody());
    }

    @ExceptionHandler(InvalidFieldFormatException.class)
    public ResponseEntity<ErrorInfo> handleInvalidFieldFormatException(InvalidFieldFormatException ex) {
        return build(HttpStatus.BAD_REQUEST, "1013", ex.getMessage(), ex);
    }

    /**
     * Excepciones de Spring MVC que ya traen su estado (404 de ruta, 405, parámetro faltante...).
     */
    @ExceptionHandler(org.springframework.web.ErrorResponseException.class)
    public ResponseEntity<ErrorInfo> handleSpringErrorResponse(org.springframework.web.ErrorResponseException ex) {
        return fromErrorResponse(ex, ex);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorInfo> handleUnexpected(Exception ex) {
        if (ex instanceof ErrorResponse errorResponse) {
            return fromErrorResponse(errorResponse, ex);
        }
        log.error("Error no controlado", ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "9999",
                "Ocurrió un error inesperado. Intenta de nuevo más tarde.", ex);
    }

    private ResponseEntity<ErrorInfo> fromErrorResponse(ErrorResponse errorResponse, Exception ex) {
        HttpStatusCode status = errorResponse.getStatusCode();
        String detail = errorResponse.getBody().getDetail();
        return ResponseEntity.status(status).body(ErrorInfo.builder()
                .code(String.valueOf(status.value()))
                .timestamp(String.valueOf(LocalDateTime.now()))
                .description(detail != null ? detail : "La petición no se pudo procesar.")
                .exception(ex.getClass().getSimpleName())
                .build());
    }

    private static ResponseEntity<ErrorInfo> build(HttpStatus status, String code, String description, Exception ex) {
        return ResponseEntity.status(status).body(ErrorInfo.builder()
                .code(code)
                .timestamp(String.valueOf(LocalDateTime.now()))
                .description(description)
                .exception(ex.getClass().getSimpleName())
                .build());
    }
}
