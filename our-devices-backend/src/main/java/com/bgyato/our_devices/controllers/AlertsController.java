package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.alerts.AlertSettingsRequestDTO;
import com.bgyato.our_devices.models.dto.alerts.AlertSettingsResponseDTO;
import com.bgyato.our_devices.models.dto.alerts.DeviceAlertsMuteDTO;
import com.bgyato.our_devices.services.alerts.AlertSettingsService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** Alertas del usuario autenticado: sin reportar por X horas y batería baja sin cargar. */
@RestController
@RequestMapping("/alerts")
@RequiredArgsConstructor
public class AlertsController {

    private final AlertSettingsService alertSettingsService;

    @GetMapping("/settings")
    public ResponseEntity<AlertSettingsResponseDTO> getSettings(@AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(alertSettingsService.get(user.getUsername()));
    }

    @PutMapping("/settings")
    public ResponseEntity<AlertSettingsResponseDTO> updateSettings(@Valid @RequestBody AlertSettingsRequestDTO request,
                                                                   @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(alertSettingsService.update(user.getUsername(), request));
    }

    @PutMapping("/devices/{deviceId}")
    public ResponseEntity<Void> setDeviceMuted(@PathVariable String deviceId,
                                               @Valid @RequestBody DeviceAlertsMuteDTO request,
                                               @AuthenticationPrincipal UserDetails user) {
        alertSettingsService.setDeviceMuted(user.getUsername(), deviceId, request.muted());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/test")
    public ResponseEntity<Map<String, String>> sendTest(@AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(alertSettingsService.sendTest(user.getUsername()));
    }
}
