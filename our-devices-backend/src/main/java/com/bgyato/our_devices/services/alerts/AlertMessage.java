package com.bgyato.our_devices.services.alerts;

/** Aviso listo para enviar: asunto (correo) y texto plano. */
public record AlertMessage(String subject, String text) {
}
