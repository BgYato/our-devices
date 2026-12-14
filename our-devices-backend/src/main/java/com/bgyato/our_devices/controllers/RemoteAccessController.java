package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.services.remote.MeshCentralException;
import com.bgyato.our_devices.services.remote.RemoteAccessService;
import com.bgyato.our_devices.services.remote.RemoteAccessService.AgentInfo;
import com.bgyato.our_devices.services.remote.RemoteAccessService.RemoteSession;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** Acceso remoto con MeshCentral: instalador del agente y enlace al escritorio de un equipo. */
@Slf4j
@RestController
@RequiredArgsConstructor
public class RemoteAccessController {

    private final RemoteAccessService remoteAccess;

    @GetMapping("/remote-access/agent")
    public ResponseEntity<AgentInfo> agent(@AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(remoteAccess.agentFor(user.getUsername()));
    }

    @GetMapping("/devices/{id}/remote")
    public ResponseEntity<RemoteSession> session(@PathVariable String id, @AuthenticationPrincipal UserDetails user) {
        return ResponseEntity.ok(remoteAccess.sessionFor(id, user.getUsername()));
    }

    @ExceptionHandler(MeshCentralException.class)
    public ResponseEntity<Map<String, String>> meshCentralDown(MeshCentralException ex) {
        log.warn("Acceso remoto no disponible: {}", ex.getMessage(), ex.getCause());
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(Map.of("code", "502", "description", ex.getMessage()));
    }
}
