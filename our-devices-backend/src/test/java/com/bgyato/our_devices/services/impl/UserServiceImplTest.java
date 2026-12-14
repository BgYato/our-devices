package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.models.dto.user.UsersCreateDTO;
import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdateDTO;
import com.bgyato.our_devices.exceptions.commons.EntityAlreadyExistsException;
import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.modelmapper.ModelMapper;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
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
    private PasswordEncoder passwordEncoder;
    @Mock
    private OidcUserInfoClient oidcUserInfoClient;

    @InjectMocks
    private UserServiceImpl service;

    @Test
    void createsAccountWithNormalizedIdentifiersAndEncodedPassword() {
        UsersCreateDTO input = new UsersCreateDTO(
                "  Jane ", " Doe  ", " JANE@EXAMPLE.COM ", " Jane.Doe ", "password123");
        UserEntity mapped = UserEntity.builder().password("password123").build();
        UsersResponseDTO response = new UsersResponseDTO();

        when(userRepository.existsByEmailOrUsernameAndIsDeletedFalse(
                "jane@example.com", "jane.doe")).thenReturn(false);
        when(modelMapper.map(input, UserEntity.class)).thenReturn(mapped);
        when(passwordEncoder.encode("password123")).thenReturn("encoded-password");
        when(userRepository.save(any(UserEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(modelMapper.map(mapped, UsersResponseDTO.class)).thenReturn(response);

        UsersResponseDTO result = service.saveUser(input);

        assertEquals(response, result);
        assertEquals("Jane", mapped.getFirstName());
        assertEquals("Doe", mapped.getLastName());
        assertEquals("jane@example.com", mapped.getEmail());
        assertEquals("jane.doe", mapped.getUsername());
        assertEquals("encoded-password", mapped.getPassword());
        verify(userRepository).save(mapped);
    }

    @Test
    void getUserByIdMapsTheEntityNotTheOptional() {
        UserEntity entity = UserEntity.builder().id("u1").email("jane@example.com").build();
        UsersResponseDTO response = new UsersResponseDTO();
        when(userRepository.findByIdAndIsDeletedFalse("u1")).thenReturn(Optional.of(entity));
        when(modelMapper.map(entity, UsersResponseDTO.class)).thenReturn(response);

        assertEquals(response, service.getUserById("u1"));
    }

    @Test
    void getUserByIdFailsForMissingUser() {
        when(userRepository.findByIdAndIsDeletedFalse("missing")).thenReturn(Optional.empty());

        assertThrows(EntityNotFoundException.class, () -> service.getUserById("missing"));
    }

    @Test
    void updatesOnlyTheAuthenticatedUserAndNormalizesIdentifiers() {
        UserEntity current = UserEntity.builder().id("u1").email("jane@example.com").username("jane").build();
        when(userRepository.findByEmailAndIsDeletedFalse("jane@example.com")).thenReturn(Optional.of(current));
        when(userRepository.existsByEmailAndIsDeletedFalse("new@example.com")).thenReturn(false);
        when(userRepository.existsByUsernameAndIsDeletedFalse("new.jane")).thenReturn(false);

        UsersUpdateDTO update = new UsersUpdateDTO(" New.Jane ", " Jane ", null, " NEW@Example.com ");
        service.updateUser("jane@example.com", update);

        assertEquals("new@example.com", current.getEmail());
        assertEquals("new.jane", current.getUsername());
        assertEquals("Jane", current.getFirstName());
        verify(userRepository).save(current);
        verify(userRepository, never()).findById(any());
    }

    @Test
    void rejectsEmailAlreadyUsedByAnotherAccount() {
        UserEntity current = UserEntity.builder().id("u1").email("jane@example.com").build();
        when(userRepository.findByEmailAndIsDeletedFalse("jane@example.com")).thenReturn(Optional.of(current));
        when(userRepository.existsByEmailAndIsDeletedFalse("taken@example.com")).thenReturn(true);

        UsersUpdateDTO update = new UsersUpdateDTO(null, null, null, "Taken@Example.com");

        assertThrows(EntityAlreadyExistsException.class, () -> service.updateUser("jane@example.com", update));
        verify(userRepository, never()).save(any());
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
