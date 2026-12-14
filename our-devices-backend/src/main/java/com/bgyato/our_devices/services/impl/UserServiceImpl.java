package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.bgyato.our_devices.services.interfaces.IUserService;

import lombok.AllArgsConstructor;
import org.modelmapper.ModelMapper;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Service
@AllArgsConstructor
public class UserServiceImpl implements IUserService {

    /** La columna es obligatoria por compatibilidad, pero no hay inicio de sesión local. */
    static final String NO_LOCAL_PASSWORD = "!oidc";

    private final IUserRepository userRepository;
    private final ModelMapper modelMapper;
    private final OidcUserInfoClient oidcUserInfoClient;

    @Override
    public UsersResponseDTO getCurrentUser(String email) {
        return modelMapper.map(findActiveByEmail(email), UsersResponseDTO.class);
    }

    @Override
    @Transactional
    public UsersResponseDTO getCurrentUser(Jwt jwt) {
        String subject = jwt.getSubject();
        if (subject == null || subject.isBlank()) {
            throw new AccessDeniedException("El token no contiene un subject válido.");
        }

        Map<String, Object> profile = oidcUserInfoClient.getProfile(jwt);
        if (!subject.equals(profile.get("sub"))) {
            throw new AccessDeniedException("El perfil OIDC no coincide con el subject autenticado.");
        }

        String emailClaim = profile.get("email") instanceof String value ? value : null;
        String verifiedEmail = emailClaim != null && !emailClaim.isBlank()
                && Boolean.TRUE.equals(profile.get("email_verified"))
                ? normalize(emailClaim) : null;

        Optional<UserEntity> linkedUser = userRepository.findByOidcSubject(subject);
        if (linkedUser.isPresent()) {
            UserEntity user = linkedUser.get();
            if (user.isDeleted()) {
                throw new AccessDeniedException("La cuenta está desactivada.");
            }
            return modelMapper.map(syncOidcProfile(user, profile, verifiedEmail), UsersResponseDTO.class);
        }

        UserEntity user = verifiedEmail == null
                ? null : userRepository.findByEmail(verifiedEmail).orElse(null);
        if (user != null && (user.isDeleted() || user.getOidcSubject() != null)) {
            throw new AccessDeniedException("La cuenta local no se puede vincular a esta identidad.");
        }

        if (user == null) {
            if (verifiedEmail == null) {
                throw new AccessDeniedException("Se requiere un correo OIDC verificado para crear la cuenta.");
            }
            String usernameBase = profile.get("preferred_username") instanceof String preferredUsername
                    && !preferredUsername.isBlank()
                    ? normalize(preferredUsername)
                    : verifiedEmail.substring(0, verifiedEmail.indexOf('@'));
            String username = usernameBase;
            if (userRepository.existsByUsername(username)) {
                username = usernameBase + "-" + UUID.randomUUID().toString().substring(0, 8);
            }
            String fullName = profile.get("name") instanceof String name ? name.trim() : "";
            String[] nameParts = fullName.isBlank() ? new String[]{username, ""}
                    : fullName.split("\\s+", 2);
            user = UserEntity.builder()
                    .username(username)
                    .firstName(nameParts[0])
                    .lastName(nameParts.length > 1 ? nameParts[1] : "")
                    .email(verifiedEmail)
                    .password(NO_LOCAL_PASSWORD)
                    .build();
        }

        user.setOidcSubject(subject);
        return modelMapper.map(
                userRepository.save(syncOidcProfile(user, profile, verifiedEmail)),
                UsersResponseDTO.class
        );
    }

    private UserEntity findActiveByEmail(String email) {
        return userRepository.findByEmailAndIsDeletedFalse(email)
                .orElseThrow(() -> new EntityNotFoundException("No se encontró al usuario con dicho correo."));
    }

    private UserEntity syncOidcProfile(UserEntity user, Map<String, Object> profile, String verifiedEmail) {
        boolean changed = false;
        String preferredUsername = profile.get("preferred_username") instanceof String value
                ? normalize(value) : null;
        if (preferredUsername != null && !preferredUsername.isBlank()
                && !preferredUsername.equals(user.getUsername())
                && !userRepository.existsByUsername(preferredUsername)) {
            user.setUsername(preferredUsername);
            changed = true;
        }

        String fullName = profile.get("name") instanceof String value ? value.trim() : null;
        if (fullName != null && !fullName.isBlank()) {
            String[] nameParts = fullName.split("\\s+", 2);
            String lastName = nameParts.length > 1 ? nameParts[1] : "";
            if (!nameParts[0].equals(user.getFirstName()) || !lastName.equals(user.getLastName())) {
                user.setFirstName(nameParts[0]);
                user.setLastName(lastName);
                changed = true;
            }
        }

        if (verifiedEmail != null && !verifiedEmail.equals(user.getEmail())) {
            UserEntity emailOwner = userRepository.findByEmail(verifiedEmail).orElse(null);
            if (emailOwner == null || user.getId().equals(emailOwner.getId())) {
                user.setEmail(verifiedEmail);
                changed = true;
            }
        }
        return changed ? userRepository.save(user) : user;
    }

    private static String normalize(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }

}
