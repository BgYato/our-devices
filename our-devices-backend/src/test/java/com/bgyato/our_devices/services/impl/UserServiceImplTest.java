package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.modelmapper.ModelMapper;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.Jwt;

import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class UserServiceImplTest {

    @Mock
    private IUserRepository userRepository;
    @Mock
    private ModelMapper modelMapper;
    @Mock
    private OidcUserInfoClient oidcUserInfoClient;

    @InjectMocks
    private UserServiceImpl service;

    @Test
    void createsAnOidcAccountWithoutUsableLocalPassword() {
        Jwt jwt = Jwt.withTokenValue("token").header("alg", "RS256").subject("oidc-subject").build();
        when(oidcUserInfoClient.getProfile(jwt)).thenReturn(Map.of(
                "sub", "oidc-subject",
                "email", "Jane@Example.com",
                "email_verified", true,
                "preferred_username", "Jane",
                "name", "Jane Doe"
        ));
        when(userRepository.findByOidcSubject("oidc-subject")).thenReturn(Optional.empty());
        when(userRepository.findByEmail("jane@example.com")).thenReturn(Optional.empty());
        when(userRepository.save(any(UserEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(modelMapper.map(any(UserEntity.class), eq(UsersResponseDTO.class))).thenReturn(new UsersResponseDTO());

        service.getCurrentUser(jwt);

        ArgumentCaptor<UserEntity> saved = ArgumentCaptor.forClass(UserEntity.class);
        verify(userRepository).save(saved.capture());
        assertEquals("oidc-subject", saved.getValue().getOidcSubject());
        assertEquals("jane@example.com", saved.getValue().getEmail());
        assertEquals("jane", saved.getValue().getUsername());
        assertEquals("Jane", saved.getValue().getFirstName());
        assertEquals("Doe", saved.getValue().getLastName());
        assertEquals(UserServiceImpl.NO_LOCAL_PASSWORD, saved.getValue().getPassword());
    }

    @Test
    void linksOnlyAnActiveLocalAccountWithVerifiedOidcEmail() {
        Jwt jwt = Jwt.withTokenValue("token").header("alg", "RS256").subject("oidc-subject").build();
        UserEntity existing = UserEntity.builder()
                .id("u1")
                .username("jane")
                .email("jane@example.com")
                .build();
        when(oidcUserInfoClient.getProfile(jwt)).thenReturn(Map.of(
                "sub", "oidc-subject",
                "email", "JANE@example.com",
                "email_verified", true
        ));
        when(userRepository.findByOidcSubject("oidc-subject")).thenReturn(Optional.empty());
        when(userRepository.findByEmail("jane@example.com")).thenReturn(Optional.of(existing));
        when(userRepository.save(existing)).thenReturn(existing);
        UsersResponseDTO response = new UsersResponseDTO();
        when(modelMapper.map(existing, UsersResponseDTO.class)).thenReturn(response);

        assertEquals(response, service.getCurrentUser(jwt));
        assertEquals("oidc-subject", existing.getOidcSubject());
        verify(userRepository).save(existing);
    }

    @Test
    void rejectsUnverifiedEmailWhenCreatingAnOidcAccount() {
        Jwt jwt = Jwt.withTokenValue("token").header("alg", "RS256").subject("oidc-subject").build();
        when(oidcUserInfoClient.getProfile(jwt)).thenReturn(Map.of(
                "sub", "oidc-subject",
                "email", "jane@example.com",
                "email_verified", false
        ));
        when(userRepository.findByOidcSubject("oidc-subject")).thenReturn(Optional.empty());

        assertThrows(AccessDeniedException.class, () -> service.getCurrentUser(jwt));
        verify(userRepository, never()).save(any());
    }
}
