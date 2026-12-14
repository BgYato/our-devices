package com.bgyato.our_devices.models.dto.device;

/**
 * Credencial del agente de escritorio para un equipo. Solo se entrega una vez: el servidor
 * guarda su hash.
 */
public record AgentTokenResponseDTO(String token) {
}
