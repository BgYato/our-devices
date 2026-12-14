package com.bgyato.our_devices.security;

import com.bgyato.our_devices.exceptions.commons.TooManyRequestsException;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;

class LoginAttemptServiceTest {

    private static class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-01-01T00:00:00Z");
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
        void advance(Duration d) { now = now.plus(d); }
    }

    private final MutableClock clock = new MutableClock();
    private final LoginAttemptService service = new LoginAttemptService(3, 5, Duration.ofMinutes(15), clock);

    @Test
    void blocksAccountAfterMaxFailuresRegardlessOfCase() {
        service.recordFailure("Jane", "1.1.1.1");
        service.recordFailure("jane", "2.2.2.2");
        service.checkAllowed("jane", "3.3.3.3");
        service.recordFailure("JANE ", "3.3.3.3");

        TooManyRequestsException ex = assertThrows(TooManyRequestsException.class,
                () -> service.checkAllowed("jane", "9.9.9.9"));
        assertTrue(ex.getRetryAfterSeconds() > 0);
    }

    @Test
    void blocksIpAfterMaxFailuresAcrossAccounts() {
        for (int i = 0; i < 5; i++) {
            service.recordFailure("user" + i, "1.1.1.1");
        }

        assertThrows(TooManyRequestsException.class, () -> service.checkAllowed("someone-else", "1.1.1.1"));
        assertDoesNotThrow(() -> service.checkAllowed("someone-else", "2.2.2.2"));
    }

    @Test
    void unblocksAfterWindow() {
        for (int i = 0; i < 3; i++) {
            service.recordFailure("jane", "ip" + i);
        }
        clock.advance(Duration.ofMinutes(16));

        assertDoesNotThrow(() -> service.checkAllowed("jane", "1.1.1.1"));
    }

    @Test
    void successResetsAccountCounter() {
        service.recordFailure("jane", "1.1.1.1");
        service.recordFailure("jane", "1.1.1.1");
        service.recordSuccess("jane");
        service.recordFailure("jane", "1.1.1.1");

        assertDoesNotThrow(() -> service.checkAllowed("jane", "2.2.2.2"));
    }
}
