package com.bgyato.our_devices.models.dto.device;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DeviceHeartbeatDTOTest {

    private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

    private int violations(String rustdeskId) {
        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setRustdeskId(rustdeskId);
        return validator.validateProperty(heartbeat, "rustdeskId").size();
    }

    @Test
    void rustdeskIdAcceptsRealIdsAndRejectsCommandLineOptions() {
        assertEquals(0, violations("123456789"));
        assertEquals(0, violations("mi_pc-01"));
        assertEquals(0, violations(null));
        assertTrue(violations("--help") > 0, "se pasaría como opción a rustdesk");
        assertTrue(violations("-123456") > 0);
        assertTrue(violations("123 456") > 0);
        assertTrue(violations("12345") > 0);
    }
}
