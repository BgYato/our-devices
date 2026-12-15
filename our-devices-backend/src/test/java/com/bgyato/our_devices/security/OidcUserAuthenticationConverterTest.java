package com.bgyato.our_devices.security;

import com.bgyato.our_devices.controllers.DevicesController;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.bgyato.our_devices.services.impl.DeviceHistoryService;
import com.bgyato.our_devices.services.impl.LocationHistoryService;
import com.bgyato.our_devices.services.interfaces.IDeviceService;
import com.bgyato.our_devices.services.interfaces.IUserService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class OidcUserAuthenticationConverterTest {

    private final IUserRepository repository = mock(IUserRepository.class);
    private final IUserService userService = mock(IUserService.class);
    private final UserDetailsService userDetailsService = mock(UserDetailsService.class);
    private final OidcUserAuthenticationConverter converter =
            new OidcUserAuthenticationConverter(repository, userService, userDetailsService);

    private final Jwt jwt = Jwt.withTokenValue("token").header("alg", "RS256").subject("sub-1")
            .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
    private final UserEntity jane = UserEntity.builder().id("u1").email("jane@example.com").oidcSubject("sub-1").build();
    private final UserDetails janeDetails = User.withUsername("u1").password("!oidc").roles("USER").build();

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void linkedUserBecomesTheLocalPrincipalWithoutCallingUserinfo() {
        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.of(jane));
        when(userDetailsService.loadUserByUsername("u1")).thenReturn(janeDetails);

        AbstractAuthenticationToken auth = converter.convert(jwt);

        assertSame(janeDetails, auth.getPrincipal());
        assertSame(jwt, auth.getCredentials());
        assertTrue(auth.isAuthenticated());
        assertEquals(List.of("ROLE_USER"), auth.getAuthorities().stream().map(a -> a.getAuthority()).toList());
        verifyNoInteractions(userService);
    }

    /** Una Cuenta bgyato sin correo también entra: el principal es el id local. */
    @Test
    void acceptsAccountsWithoutEmail() {
        UserEntity noEmail = UserEntity.builder().id("u2").oidcSubject("sub-1").build();
        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.of(noEmail));
        when(userDetailsService.loadUserByUsername("u2"))
                .thenReturn(User.withUsername("u2").password("!oidc").roles("USER").build());

        assertEquals("u2", converter.convert(jwt).getName());
    }

    /** ProviderManager llama a eraseCredentials() tras autenticar: el token debe seguir ahí para /users/me. */
    @Test
    void tokenSurvivesCredentialErasure() {
        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.of(jane));
        when(userDetailsService.loadUserByUsername("u1")).thenReturn(janeDetails);

        AbstractAuthenticationToken auth = converter.convert(jwt);
        auth.eraseCredentials();

        assertSame(jwt, auth.getCredentials());
        assertEquals("u1", auth.getName());
    }

    @Test
    void unknownSubjectIsProvisionedOnFirstRequest() {
        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.empty(), Optional.of(jane));
        when(userDetailsService.loadUserByUsername("u1")).thenReturn(janeDetails);

        assertSame(janeDetails, converter.convert(jwt).getPrincipal());
        verify(userService).getCurrentUser(jwt);
    }

    @Test
    void deactivatedOrUnlinkableAccountsAreAuthenticationFailures() {
        jane.setDeleted(true);
        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.of(jane));
        assertThrows(DisabledException.class, () -> converter.convert(jwt));

        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.empty());
        when(userService.getCurrentUser(jwt)).thenThrow(new AccessDeniedException("sin correo verificado"));
        assertThrows(DisabledException.class, () -> converter.convert(jwt));
    }

    /** Antes los controladores recibían un principal null con tokens OIDC y respondían 500. */
    @Test
    void devicesEndpointsReceiveTheLocalUserWithAnOidcToken() throws Exception {
        when(repository.findByOidcSubject("sub-1")).thenReturn(Optional.of(jane));
        when(userDetailsService.loadUserByUsername("u1")).thenReturn(janeDetails);
        IDeviceService devices = mock(IDeviceService.class);
        when(devices.getDevicesForCurrentUser("u1")).thenReturn(List.of());
        MockMvc mvc = MockMvcBuilders.standaloneSetup(
                        new DevicesController(devices, mock(DeviceAgentTokenService.class), mock(DeviceHistoryService.class),
                                mock(LocationHistoryService.class)))
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
                .build();
        SecurityContextHolder.getContext().setAuthentication(converter.convert(jwt));

        mvc.perform(get("/devices/me")).andExpect(status().isOk());
        verify(devices).getDevicesForCurrentUser("u1");
    }
}
