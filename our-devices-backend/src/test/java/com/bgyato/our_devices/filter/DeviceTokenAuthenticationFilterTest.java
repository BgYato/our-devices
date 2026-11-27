package com.bgyato.our_devices.filter;

import com.bgyato.our_devices.security.DeviceAgentTokenService;
import com.bgyato.our_devices.security.DeviceAgentTokenService.AgentIdentity;
import com.bgyato.our_devices.security.SecurityErrorResponder;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DeviceTokenAuthenticationFilterTest {

    private static final String TOKEN = "odd_valid";

    private final DeviceAgentTokenService tokenService = mock(DeviceAgentTokenService.class);
    private final UserDetailsService userDetailsService = mock(UserDetailsService.class);
    private final DeviceTokenAuthenticationFilter filter = new DeviceTokenAuthenticationFilter(
            tokenService, userDetailsService, new SecurityErrorResponder(new ObjectMapper()));

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private MockHttpServletRequest request(String method, String path, String authorization) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        if (authorization != null) {
            request.addHeader("Authorization", authorization);
        }
        return request;
    }

    private void validToken() {
        when(tokenService.authenticate(TOKEN))
                .thenReturn(Optional.of(new AgentIdentity("device-1", "owner@example.com")));
        when(userDetailsService.loadUserByUsername("owner@example.com"))
                .thenReturn(User.withUsername("owner@example.com").password("x").roles("USER", "ADMIN").build());
    }

    @Test
    void heartbeatOfOwnDeviceAuthenticatesWithAgentRoleOnly() throws Exception {
        validToken();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("POST", "/devices/device-1/heartbeat", "Device " + TOKEN),
                new MockHttpServletResponse(), chain);

        assertNotNull(chain.getRequest());
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        assertEquals("owner@example.com", authentication.getName());
        assertEquals(java.util.List.of(DeviceTokenAuthenticationFilter.AGENT_ROLE),
                authentication.getAuthorities().stream().map(GrantedAuthority::getAuthority).toList());
    }

    @Test
    void otherRoutesAreForbidden() throws Exception {
        validToken();
        for (String[] route : new String[][]{
                {"GET", "/devices/me"},
                {"GET", "/users/me"},
                {"POST", "/devices/device-2/heartbeat"},
                {"POST", "/devices/device-1/agent-token"},
                {"DELETE", "/devices"},
        }) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            MockFilterChain chain = new MockFilterChain();

            filter.doFilter(request(route[0], route[1], "Device " + TOKEN), response, chain);

            assertEquals(403, response.getStatus(), route[0] + " " + route[1]);
            assertNull(chain.getRequest());
        }
    }

    @Test
    void unknownTokenGets401() throws Exception {
        when(tokenService.authenticate("odd_bad")).thenReturn(Optional.empty());
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("POST", "/devices/device-1/heartbeat", "Device odd_bad"), response, chain);

        assertEquals(401, response.getStatus());
        assertTrue(response.getContentAsString().contains("\"code\":\"3001\""));
        assertNull(chain.getRequest());
    }

    @Test
    void bearerTokensAreLeftToTheJwtFilter() throws Exception {
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request("GET", "/users/me", "Bearer jwt"), new MockHttpServletResponse(), chain);

        assertNotNull(chain.getRequest());
        verifyNoInteractions(tokenService);
    }
}
