package com.bgyato.our_devices.security;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class DeviceAgentTokenServiceTest {

    private final IDeviceRepository deviceRepository = mock(IDeviceRepository.class);
    private final DeviceAgentTokenService service = new DeviceAgentTokenService(deviceRepository);

    private DeviceEntity device(String ownerEmail) {
        UserEntity owner = UserEntity.builder().id("owner-1").email(ownerEmail).build();
        return DeviceEntity.builder().id("device-1").name("PC").user(owner).build();
    }

    @Test
    void issueStoresOnlyTheHash() {
        DeviceEntity device = device("owner@example.com");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));
        when(deviceRepository.save(any(DeviceEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        String token = service.issue("device-1", "owner@example.com");

        assertTrue(token.startsWith(DeviceAgentTokenService.TOKEN_PREFIX));
        assertNotEquals(token, device.getAgentTokenHash());
        assertEquals(DeviceAgentTokenService.hash(token), device.getAgentTokenHash());
    }

    @Test
    void issuingAgainRotatesTheToken() {
        DeviceEntity device = device("owner@example.com");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));

        String first = service.issue("device-1", "owner@example.com");
        String second = service.issue("device-1", "owner@example.com");

        assertNotEquals(first, second);
        assertEquals(DeviceAgentTokenService.hash(second), device.getAgentTokenHash());
    }

    @Test
    void cannotIssueForSomeoneElsesDevice() {
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device("owner@example.com")));

        assertThrows(EntityNotFoundException.class, () -> service.issue("device-1", "intruder@example.com"));
        verify(deviceRepository, never()).save(any());
    }

    @Test
    void revokeClearsTheHash() {
        DeviceEntity device = device("owner@example.com");
        device.setAgentTokenHash("abc");
        when(deviceRepository.findByIdAndIsDeletedFalse("device-1")).thenReturn(Optional.of(device));

        service.revoke("device-1", "owner@example.com");

        assertNull(device.getAgentTokenHash());
    }

    @Test
    void authenticateResolvesDeviceAndOwner() {
        String token = DeviceAgentTokenService.TOKEN_PREFIX + "secret";
        when(deviceRepository.findActiveByAgentTokenHash(DeviceAgentTokenService.hash(token)))
                .thenReturn(Optional.of(device("owner@example.com")));

        var identity = service.authenticate(token).orElseThrow();

        assertEquals("device-1", identity.deviceId());
        assertEquals("owner@example.com", identity.ownerEmail());
    }

    @Test
    void authenticateRejectsUnknownOrMalformedTokens() {
        when(deviceRepository.findActiveByAgentTokenHash(any())).thenReturn(Optional.empty());

        assertTrue(service.authenticate(DeviceAgentTokenService.TOKEN_PREFIX + "unknown").isEmpty());
        assertTrue(service.authenticate("eyJhbGciOi.jwt.like").isEmpty());
        assertTrue(service.authenticate(null).isEmpty());
    }
}
