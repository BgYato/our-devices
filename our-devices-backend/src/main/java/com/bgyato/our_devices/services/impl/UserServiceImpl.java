package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.BadCredentialsException;
import com.bgyato.our_devices.exceptions.commons.EntityAlreadyExistsException;
import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.exceptions.commons.InvalidFieldFormatException;
import com.bgyato.our_devices.models.dto.PasswordDTO;
import com.bgyato.our_devices.models.dto.user.UsersCreateDTO;
import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdateDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdatePasswordDTO;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.bgyato.our_devices.services.interfaces.IUserService;

import lombok.AllArgsConstructor;
import org.modelmapper.ModelMapper;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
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

    private final IUserRepository userRepository;
    private final ModelMapper modelMapper;
    private final PasswordEncoder passwordEncoder;
    private final OidcUserInfoClient oidcUserInfoClient;

    @Override
    public UsersResponseDTO saveUser(UsersCreateDTO userCreateDTO) {
        String email = userCreateDTO.getEmail().trim().toLowerCase(Locale.ROOT);
        String username = userCreateDTO.getUsername().trim().toLowerCase(Locale.ROOT);
        if (validateIfUserExistsBeforeSave(email, username)) {
            throw new EntityAlreadyExistsException("El correo o nombre de usuario ya se encuentra registrado");
        }

        UserEntity user = modelMapper.map(userCreateDTO, UserEntity.class);
        user.setFirstName(userCreateDTO.getFirstName().trim());
        user.setLastName(userCreateDTO.getLastName().trim());
        user.setEmail(email);
        user.setUsername(username);
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        userRepository.save(user);

        return modelMapper.map(user, UsersResponseDTO.class);
    }

    @Override
    public UsersResponseDTO getUserById(String id) {
        return userRepository.findByIdAndIsDeletedFalse(id)
                .map(user -> modelMapper.map(user, UsersResponseDTO.class))
                .orElseThrow(() -> new EntityNotFoundException("El usuario no existe"));
    }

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
                    .password(passwordEncoder.encode(UUID.randomUUID() + UUID.randomUUID().toString()))
                    .build();
        }

        user.setOidcSubject(subject);
        return modelMapper.map(
                userRepository.save(syncOidcProfile(user, profile, verifiedEmail)),
                UsersResponseDTO.class
        );
    }

    @Override
    public UsersResponseDTO updateUser(String email, UsersUpdateDTO userUpdateDTO) {
        UserEntity user = findActiveByEmail(email);

        if (userUpdateDTO.getFirstName() != null) {
            user.setFirstName(requireText(userUpdateDTO.getFirstName(), "El nombre no puede estar vacío."));
        }

        if (userUpdateDTO.getLastName() != null) {
            user.setLastName(requireText(userUpdateDTO.getLastName(), "El apellido no puede estar vacío."));
        }

        if (userUpdateDTO.getEmail() != null) {
            String newEmail = normalize(userUpdateDTO.getEmail());
            if (!newEmail.equals(user.getEmail())) {
                if (userRepository.existsByEmailAndIsDeletedFalse(newEmail)) {
                    throw new EntityAlreadyExistsException("El correo ya existe en la base de datos");
                }
                user.setEmail(newEmail);
            }
        }

        if (userUpdateDTO.getUsername() != null) {
            String newUsername = normalize(userUpdateDTO.getUsername());
            if (!newUsername.equals(user.getUsername())) {
                if (userRepository.existsByUsernameAndIsDeletedFalse(newUsername)) {
                    throw new EntityAlreadyExistsException("El nombre de usuario ya existe en la base de datos");
                }
                user.setUsername(newUsername);
            }
        }

        userRepository.save(user);

        return modelMapper.map(user, UsersResponseDTO.class);
    }

    @Override
    public void updatePasswordUser(String email, UsersUpdatePasswordDTO usersUpdatePasswordDTO) {
        UserEntity user = findActiveByEmail(email);

        if (!passwordEncoder.matches(usersUpdatePasswordDTO.getLastPassword(), user.getPassword())) {
            throw new BadCredentialsException("La contraseña actual es incorrecta.");
        }

        user.setPassword(passwordEncoder.encode(usersUpdatePasswordDTO.getNewPassword()));
        userRepository.save(user);
    }

    @Override
    public void deleteUser(String email, PasswordDTO password) {
        UserEntity user = findActiveByEmail(email);

        if (!passwordEncoder.matches(password.getPassword(), user.getPassword())) {
            throw new BadCredentialsException("La contraseña actual es incorrecta.");
        }

        user.setDeleted(true);
        userRepository.save(user);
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

    private static String requireText(String value, String message) {
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            throw new InvalidFieldFormatException(message);
        }
        return trimmed;
    }

    private boolean validateIfUserExistsBeforeSave(String email, String username) {
        if (email == null && username == null) {
            return false;
        }
        return userRepository.existsByEmailOrUsernameAndIsDeletedFalse(email, username);
    }

}
