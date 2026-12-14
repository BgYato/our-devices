package com.bgyato.our_devices.security;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

/**
 * Credenciales de larga duración para el agente de escritorio.
 *
 * <p>El JWT del usuario caduca a las 24 h; el agente sigue reportando el estado del equipo con
 * esta credencial, que solo sirve para ese equipo y para las rutas de reporte (ver
 * {@code DeviceTokenAuthenticationFilter}). Emitir una nueva invalida la anterior, y eliminar
 * el dispositivo la invalida también.</p>
 */
@Service
@RequiredArgsConstructor
public class DeviceAgentTokenService {

    public static final String TOKEN_PREFIX = "odd_";
    private static final int TOKEN_BYTES = 32;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final IDeviceRepository deviceRepository;

    public record AgentIdentity(String deviceId, String ownerEmail) {
    }

    @Transactional
    public String issue(String deviceId, String ownerEmail) {
        DeviceEntity device = findOwnedDevice(deviceId, ownerEmail);
        byte[] bytes = new byte[TOKEN_BYTES];
        RANDOM.nextBytes(bytes);
        String token = TOKEN_PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        device.setAgentTokenHash(hash(token));
        deviceRepository.save(device);
        return token;
    }

    @Transactional
    public void revoke(String deviceId, String ownerEmail) {
        DeviceEntity device = findOwnedDevice(deviceId, ownerEmail);
        device.setAgentTokenHash(null);
        deviceRepository.save(device);
    }

    @Transactional(readOnly = true)
    public Optional<AgentIdentity> authenticate(String token) {
        if (token == null || !token.startsWith(TOKEN_PREFIX)) {
            return Optional.empty();
        }
        return deviceRepository.findActiveByAgentTokenHash(hash(token))
                .map(device -> new AgentIdentity(device.getId(), device.getUser().getEmail()));
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 no está disponible.", e);
        }
    }

    private DeviceEntity findOwnedDevice(String deviceId, String ownerEmail) {
        return deviceRepository.findByIdAndIsDeletedFalse(deviceId)
                .filter(device -> device.getUser().getEmail().equalsIgnoreCase(ownerEmail))
                .orElseThrow(() -> new EntityNotFoundException("No se encontró el dispositivo."));
    }
}
