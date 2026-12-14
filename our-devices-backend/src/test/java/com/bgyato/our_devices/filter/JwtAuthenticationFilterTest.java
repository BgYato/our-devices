package com.bgyato.our_devices.filter;

import com.bgyato.our_devices.exceptions.commons.JwtTokenErrorException;
import com.bgyato.our_devices.security.SecurityErrorResponder;
import com.bgyato.our_devices.services.impl.JwtServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class JwtAuthenticationFilterTest {

    private final JwtServiceImpl jwtService = mock(JwtServiceImpl.class);
    private final UserDetailsService userDetailsService = mock(UserDetailsService.class);
    private final JwtAuthenticationFilter filter = new JwtAuthenticationFilter(
            jwtService, userDetailsService, new SecurityErrorResponder(new ObjectMapper()), new ObjectMapper());

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private MockHttpServletRequest request(String method, String path, String token) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        if (token != null) {
            request.addHeader("Authorization", "Bearer " + token);
        }
        return request;
    }

    @Test
    void invalidTokenGets401Json() throws Exception {
        when(jwtService.getEmailFromToken("bad")).thenThrow(new JwtTokenErrorException("El token no es válido."));
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("GET", "/devices/me", "bad"), response, chain);

        assertEquals(401, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"code\":\"3001\""));
        assertNull(chain.getRequest(), "la petición no debe continuar");
    }

    @Test
    void tokenOfDeletedUserGets401() throws Exception {
        when(jwtService.getEmailFromToken("t")).thenReturn("gone@example.com");
        when(userDetailsService.loadUserByUsername("gone@example.com")).thenThrow(new UsernameNotFoundException("x"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request("GET", "/users/me", "t"), response, new MockFilterChain());

        assertEquals(401, response.getStatus());
    }

    @Test
    void validTokenAuthenticates() throws Exception {
        var user = User.withUsername("jane@example.com").password("x").roles("USER").build();
        when(jwtService.getEmailFromToken("t")).thenReturn("jane@example.com");
        when(userDetailsService.loadUserByUsername("jane@example.com")).thenReturn(user);
        when(jwtService.isTokenValid("t", user)).thenReturn(true);
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("GET", "/users/me", "t"), new MockHttpServletResponse(), chain);

        assertNotNull(chain.getRequest());
        assertEquals("jane@example.com", SecurityContextHolder.getContext().getAuthentication().getName());
    }

    @Test
    void oidcTokenIsLeftForTheResourceServerDecoder() throws Exception {
        ReflectionTestUtils.setField(filter, "oidcIssuer", "https://auth.bgyato.com");
        String claims = Base64.getUrlEncoder().withoutPadding().encodeToString(
                "{\"iss\":\"https://auth.bgyato.com\"}".getBytes(StandardCharsets.UTF_8));
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("GET", "/users/me", "header." + claims + ".signature"),
                new MockHttpServletResponse(), chain);

        assertNotNull(chain.getRequest());
        verifyNoInteractions(jwtService, userDetailsService);
    }

    @Test
    void loginIgnoresStaleTokens() throws Exception {
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("POST", "/auth/login", "expired"), new MockHttpServletResponse(), chain);

        assertNotNull(chain.getRequest());
        verifyNoInteractions(jwtService);
    }
}
