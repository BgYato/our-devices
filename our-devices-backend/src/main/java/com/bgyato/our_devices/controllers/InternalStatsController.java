package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.internal.InternalStatsDTO;
import com.bgyato.our_devices.models.dto.internal.ReportsHealthDTO;
import com.bgyato.our_devices.services.impl.InternalStatsService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Endpoints para el panel de servicios. Los protege una credencial compartida (APP_STATS_TOKEN),
 * en la cabecera X-Stats-Token o, para los chequeos HTTP del panel, en ?token=. Sin credencial
 * configurada, o con una incorrecta, responden 404 para no revelar que existen. Además, nginx
 * solo los sirve a peticiones que no llegan por Cloudflare.
 */
@RestController
@RequestMapping("/internal")
public class InternalStatsController {

    private final InternalStatsService statsService;
    private final byte[] expectedTokenDigest;

    public InternalStatsController(InternalStatsService statsService,
                                   @Value("${app.stats.token:}") String token) {
        this.statsService = statsService;
        String trimmed = token == null ? "" : token.trim();
        this.expectedTokenDigest = trimmed.isEmpty() ? null : sha256(trimmed);
    }

    @GetMapping("/stats")
    public ResponseEntity<InternalStatsDTO> stats(
            @RequestHeader(value = "X-Stats-Token", required = false) String header,
            @RequestParam(value = "token", required = false) String query) {
        if (!authorized(header, query)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(statsService.stats());
    }

    /** 200 mientras algún dispositivo reporte dentro del margen; 503 si nadie reporta hace rato. */
    @GetMapping("/reports-health")
    public ResponseEntity<ReportsHealthDTO> reportsHealth(
            @RequestHeader(value = "X-Stats-Token", required = false) String header,
            @RequestParam(value = "token", required = false) String query) {
        if (!authorized(header, query)) {
            return ResponseEntity.notFound().build();
        }
        ReportsHealthDTO health = statsService.reportsHealth();
        HttpStatus status = InternalStatsService.STATUS_STALE.equals(health.status())
                ? HttpStatus.SERVICE_UNAVAILABLE
                : HttpStatus.OK;
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(health);
    }

    boolean authorized(String header, String query) {
        if (expectedTokenDigest == null) {
            return false;
        }
        String provided = header != null && !header.isBlank() ? header.trim() : query;
        if (provided == null || provided.isBlank()) {
            return false;
        }
        // Compara resúmenes de igual longitud en tiempo constante.
        return MessageDigest.isEqual(expectedTokenDigest, sha256(provided.trim()));
    }

    private static byte[] sha256(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 no disponible", e);
        }
    }
}
