package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.JwtTokenErrorException;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Base64;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class JwtServiceImplTest {

    private static final String KEY_A = Base64.getEncoder().encodeToString(new byte[32]);
    private static final String KEY_B = Base64.getEncoder().encodeToString(
            "another-key-with-at-least-32-bytes!!".getBytes());

    private final UserDetails user = User.withUsername("jane@example.com").password("x").roles("USER").build();

    @Test
    void refusesToStartWithoutKey() {
        assertThrows(IllegalStateException.class, () -> new JwtServiceImpl(""));
        assertThrows(IllegalStateException.class, () -> new JwtServiceImpl(null));
    }

    @Test
    void refusesShortOrInvalidKeys() {
        assertThrows(IllegalStateException.class,
                () -> new JwtServiceImpl(Base64.getEncoder().encodeToString(new byte[16])));
        assertThrows(IllegalStateException.class, () -> new JwtServiceImpl("not base64 !!"));
    }

    @Test
    void issuesAndReadsTokens() {
        JwtServiceImpl service = new JwtServiceImpl(KEY_A);
        String token = service.getToken(Map.of("email", "jane@example.com"), user);

        assertEquals("jane@example.com", service.getEmailFromToken(token));
        assertTrue(service.isTokenValid(token, user));
    }

    @Test
    void rejectsTokensSignedWithAnotherKey() {
        String foreign = new JwtServiceImpl(KEY_B).getToken(Map.of("email", "jane@example.com"), user);

        assertThrows(JwtTokenErrorException.class, () -> new JwtServiceImpl(KEY_A).getEmailFromToken(foreign));
    }

    @Test
    void rejectsMalformedTokens() {
        assertThrows(JwtTokenErrorException.class, () -> new JwtServiceImpl(KEY_A).getEmailFromToken("not.a.jwt"));
    }
}
