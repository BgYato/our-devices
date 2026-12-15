package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.device.AgentTokenResponseDTO;
import com.bgyato.our_devices.security.DeviceAgentTokenService;
import com.bgyato.our_devices.models.dto.device.DevicesCreateDTO;
import com.bgyato.our_devices.models.dto.device.DevicesResponseDTO;
import com.bgyato.our_devices.models.dto.device.DevicesUpdateDTO;
import com.bgyato.our_devices.models.dto.device.DeviceHeartbeatDTO;
import com.bgyato.our_devices.models.dto.device.DeviceHistoryResponseDTO;
import com.bgyato.our_devices.models.dto.device.DeviceRouteResponseDTO;
import com.bgyato.our_devices.services.impl.DeviceHistoryService;
import com.bgyato.our_devices.services.impl.LocationHistoryService;
import com.bgyato.our_devices.services.interfaces.IDeviceService;
import jakarta.validation.Valid;
import lombok.AllArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;

@RestController
@RequestMapping("/devices")
@AllArgsConstructor
public class DevicesController {

    private final IDeviceService deviceService;
    private final DeviceAgentTokenService agentTokenService;
    private final DeviceHistoryService historyService;
    private final LocationHistoryService locationHistoryService;

    @PostMapping("")
    public ResponseEntity<DevicesResponseDTO> saveDevice(@Valid @RequestBody DevicesCreateDTO devicesCreateDTO,
                                                         @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.status(HttpStatus.CREATED).body(deviceService.saveDevice(devicesCreateDTO, user.getUsername()));
    }

    @PutMapping("")
    public ResponseEntity<DevicesResponseDTO> updateDevice(@RequestParam String id,
                                                           @Valid @RequestBody DevicesUpdateDTO devicesUpdateDTO,
                                                           @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(deviceService.updateDevice(devicesUpdateDTO, id, user.getUsername()));
    }

    @DeleteMapping("")  
    public ResponseEntity<Void> deleteDevice(@RequestParam String id, @AuthenticationPrincipal UserDetails user) {
        deviceService.deleteDevice(id, user.getUsername());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}")
    public ResponseEntity<DevicesResponseDTO> getDeviceById(@PathVariable String id,
                                                            @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(deviceService.getDeviceById(id, user.getUsername()));
    }

    @GetMapping("/by-user")
    public ResponseEntity<List<DevicesResponseDTO>> getDevicesByUserId(@RequestParam String userId,
                                                                       @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(deviceService.getDevicesByUserId(userId, user.getUsername()));
    }

    @GetMapping("/me")
    public ResponseEntity<List<DevicesResponseDTO>> getCurrentUserDevices(
            @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(deviceService.getDevicesForCurrentUser(user.getUsername()));
    }

    @PostMapping("/{id}/heartbeat")
    public ResponseEntity<DevicesResponseDTO> heartbeat(@PathVariable String id,
                                                        @Valid @RequestBody DeviceHeartbeatDTO heartbeat,
                                                        @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(deviceService.heartbeat(heartbeat, id, user.getUsername()));
    }

    /**
     * Emite la credencial del agente de escritorio para este equipo (invalida la anterior).
     * Requiere la sesión del usuario: la propia credencial del agente no puede llamar aquí.
     */
    @PostMapping("/{id}/agent-token")
    public ResponseEntity<AgentTokenResponseDTO> issueAgentToken(@PathVariable String id,
                                                                 @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new AgentTokenResponseDTO(agentTokenService.issue(id, user.getUsername())));
    }

    @DeleteMapping("/{id}/agent-token")
    public ResponseEntity<Void> revokeAgentToken(@PathVariable String id,
                                                 @AuthenticationPrincipal UserDetails user) {
        agentTokenService.revoke(id, user.getUsername());
        return ResponseEntity.noContent().build();
    }

    /** Métricas (una muestra cada 5 min) y sesiones de conexión de las últimas `hours` horas (máx. 30 días). */
    @GetMapping("/{id}/history")
    public ResponseEntity<DeviceHistoryResponseDTO> getHistory(@PathVariable String id,
                                                               @RequestParam(defaultValue = "24") int hours,
                                                               @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(historyService.getHistory(id, user.getUsername(), hours));
    }

    /** Recorrido entre from y to (ISO-8601; por defecto, las últimas 24 h; máx. 7 días, se guardan 30). */
    @GetMapping("/{id}/route")
    public ResponseEntity<DeviceRouteResponseDTO> getRoute(@PathVariable String id,
                                                           @RequestParam(required = false) Instant from,
                                                           @RequestParam(required = false) Instant to,
                                                           @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(locationHistoryService.getRoute(id, user.getUsername(), from, to));
    }

    /** Borra todo el recorrido guardado del dispositivo. */
    @DeleteMapping("/{id}/route")
    public ResponseEntity<Void> deleteRoute(@PathVariable String id,
                                            @AuthenticationPrincipal UserDetails user) {
        locationHistoryService.deleteRoute(id, user.getUsername());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/disconnect")
    public ResponseEntity<Void> disconnect(@PathVariable String id,
                                           @AuthenticationPrincipal UserDetails user) {
        deviceService.disconnect(id, user.getUsername());
        return ResponseEntity.noContent().build();
    }
}
