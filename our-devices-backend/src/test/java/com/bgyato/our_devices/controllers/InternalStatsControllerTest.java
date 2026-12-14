package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.internal.ReportsHealthDTO;
import com.bgyato.our_devices.services.impl.InternalStatsService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class InternalStatsControllerTest {

    @Mock
    private InternalStatsService statsService;

    @Test
    void withoutConfiguredTokenEverythingIs404() {
        InternalStatsController controller = new InternalStatsController(statsService, "  ");

        assertEquals(HttpStatus.NOT_FOUND, controller.stats("anything", null).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, controller.reportsHealth(null, "").getStatusCode());
        verifyNoInteractions(statsService);
    }

    @Test
    void wrongOrMissingTokenIs404() {
        InternalStatsController controller = new InternalStatsController(statsService, "secret");

        assertEquals(HttpStatus.NOT_FOUND, controller.stats("nope", null).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, controller.stats(null, null).getStatusCode());
        verifyNoInteractions(statsService);
    }

    @Test
    void acceptsTheTokenInHeaderOrQuery() {
        InternalStatsController controller = new InternalStatsController(statsService, "secret");

        assertTrue(controller.authorized("secret", null));
        assertTrue(controller.authorized(null, "secret"));
        assertTrue(controller.authorized("  ", "secret"));
        assertFalse(controller.authorized("wrong", "secret"));
    }

    @Test
    void staleReportsAnswer503() {
        InternalStatsController controller = new InternalStatsController(statsService, "secret");
        when(statsService.reportsHealth()).thenReturn(
                new ReportsHealthDTO(InternalStatsService.STATUS_STALE, Instant.now(), 300L, 180L));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, controller.reportsHealth(null, "secret").getStatusCode());
    }

    @Test
    void healthyOrEmptyReportsAnswer200() {
        InternalStatsController controller = new InternalStatsController(statsService, "secret");
        when(statsService.reportsHealth()).thenReturn(
                new ReportsHealthDTO(InternalStatsService.STATUS_NO_DEVICES, null, null, 180L));

        assertEquals(HttpStatus.OK, controller.reportsHealth("secret", null).getStatusCode());
    }
}
