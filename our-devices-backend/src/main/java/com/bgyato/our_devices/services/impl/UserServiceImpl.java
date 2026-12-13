package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.BadCredentialsException;
import com.bgyato.our_devices.exceptions.commons.EntityAlreadyExistsException;
import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.dto.*;
import com.bgyato.our_devices.models.dto.user.UsersCreateDTO;
import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdateDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdatePasswordDTO;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.bgyato.our_devices.services.interfaces.IUserService;

import lombok.AllArgsConstructor;
import org.modelmapper.ModelMapper;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
@AllArgsConstructor
public class UserServiceImpl implements IUserService {

    private final IUserRepository userRepository;
    private ModelMapper modelMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtServiceImpl jwtService;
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
    public List<UsersResponseDTO> getAll() {
        return userRepository.findAll().stream().map(
                user -> modelMapper.map(user, UsersResponseDTO.class)
        ).toList();
    }

    @Override
    public UsersResponseDTO getUserById(String id) {
        Optional<UserEntity> user = userRepository.findById(id);
        if (user.isEmpty()) throw new EntityNotFoundException("El usuario no existe");
        return modelMapper.map(user, UsersResponseDTO.class);
    }

    @Override
    public UsersResponseDTO updateUser(String id, UsersUpdateDTO userUpdateDTO) {
        UserEntity user = userRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("No se ha encontrado al usuario mediante el ID."));

        if (userUpdateDTO.getFirstName() != null) {
            user.setFirstName(userUpdateDTO.getFirstName());
        }

        if (userUpdateDTO.getLastName() != null) {
            user.setLastName(userUpdateDTO.getLastName());
        }

        if (userUpdateDTO.getEmail() != null && !userUpdateDTO.getEmail().equals(user.getEmail())) {
            if (userRepository.existsByEmailAndIsDeletedFalse(userUpdateDTO.getEmail())) {
                throw new EntityAlreadyExistsException("El correo ya existe en la base de datos");
            }
            user.setEmail(userUpdateDTO.getEmail());
        }

        if (userUpdateDTO.getUsername() != null && !userUpdateDTO.getUsername().equals(user.getUsername())) {
            if (userRepository.existsByUsernameAndIsDeletedFalse(userUpdateDTO.getUsername())) {
                throw new EntityAlreadyExistsException("El nombre de usuario ya existe en la base de datos");
            }
            user.setUsername(userUpdateDTO.getUsername());
        }

        userRepository.save(user);

        return modelMapper.map(user, UsersResponseDTO.class);
    }

    @Override
    public void updatePasswordUser(String id, UsersUpdatePasswordDTO usersUpdatePasswordDTO) {
        UserEntity user = userRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("No se ha encontrado al usuario mediante el ID."));

        if (!passwordEncoder.matches(usersUpdatePasswordDTO.getLastPassword(), user.getPassword())) {
            throw new BadCredentialsException("La contraseña actual es incorrecta.");
        }

        user.setPassword(passwordEncoder.encode(usersUpdatePasswordDTO.getNewPassword()));
        userRepository.save(user);
    }

    @Override
    public void deleteUser(String authorizationHeader, PasswordDTO password) {
        String token =  authorizationHeader.replace("Bearer ", "");
        String email =  jwtService.getEmailFromToken(token);
        UserEntity user = userRepository.findByEmailAndIsDeletedFalse(email)
                .orElseThrow(() -> new EntityNotFoundException("No se encontró al usuario con dicho correo."));

        if (!passwordEncoder.matches(password.getPassword(), user.getPassword())) {
            throw new BadCredentialsException("La contraseña actual es incorrecta.");
        }

        user.setDeleted(true);
        userRepository.save(user);
    }

    @Override
    public UsersResponseDTO getCurrentUser(String authorizationHeader) {
        String token =  authorizationHeader.replace("Bearer ", "");
        String email =  jwtService.getEmailFromToken(token);
        UserEntity user = userRepository.findByEmailAndIsDeletedFalse(email)
                .orElseThrow(() -> new EntityNotFoundException("No se encontró al usuario con dicho correo."));
        return modelMapper.map(user, UsersResponseDTO.class);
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
                ? emailClaim.trim().toLowerCase(Locale.ROOT) : null;

        Optional<UserEntity> linkedUser = userRepository.findByOidcSubject(subject);
        if (linkedUser.isPresent()) {
            UserEntity user = linkedUser.get();
            if (user.isDeleted()) throw new AccessDeniedException("La cuenta está desactivada.");
            user = syncOidcProfile(user, profile, verifiedEmail);
            return modelMapper.map(user, UsersResponseDTO.class);
        }

        UserEntity user = verifiedEmail == null ? null : userRepository.findByEmail(verifiedEmail).orElse(null);
        if (user != null && (user.isDeleted() || user.getOidcSubject() != null)) {
            throw new AccessDeniedException("La cuenta local no se puede vincular a esta identidad.");
        }

        if (user == null) {
            String preferredUsername = profile.get("preferred_username") instanceof String value ? value : null;
            String usernameBase = preferredUsername == null || preferredUsername.isBlank()
                    ? (verifiedEmail == null ? "user-" + subject : verifiedEmail.substring(0, verifiedEmail.indexOf('@')))
                    : preferredUsername;
            String username = usernameBase;
            if (userRepository.existsByUsername(username)) {
                username = usernameBase + "-" + UUID.randomUUID().toString().substring(0, 8);
            }
            String fullName = profile.get("name") instanceof String value ? value : null;
            String firstName = fullName == null || fullName.isBlank() ? username : fullName.trim().split("\\s+", 2)[0];
            String lastName = fullName == null || fullName.isBlank() || !fullName.trim().contains(" ")
                    ? "" : fullName.trim().substring(fullName.trim().indexOf(' ') + 1);
            user = UserEntity.builder()
                    .username(username)
                    .firstName(firstName)
                    .lastName(lastName)
                    .email(verifiedEmail)
                    .password(passwordEncoder.encode(UUID.randomUUID().toString() + UUID.randomUUID()))
                    .build();
        }

        user.setOidcSubject(subject);
        user = syncOidcProfile(user, profile, verifiedEmail);
        return modelMapper.map(userRepository.save(user), UsersResponseDTO.class);
    }

    private UserEntity syncOidcProfile(UserEntity user, Map<String, Object> profile, String verifiedEmail) {
        boolean changed = false;
        String preferredUsername = profile.get("preferred_username") instanceof String value ? value.trim() : null;
        if (preferredUsername != null && !preferredUsername.isBlank()
                && !preferredUsername.equals(user.getUsername())
                && !userRepository.existsByUsername(preferredUsername)) {
            user.setUsername(preferredUsername);
            changed = true;
        }

        String fullName = profile.get("name") instanceof String value ? value.trim() : null;
        if (fullName != null && !fullName.isBlank()) {
            String[] nameParts = fullName.split("\\s+", 2);
            String firstName = nameParts[0];
            String lastName = nameParts.length > 1 ? nameParts[1] : "";
            if (!firstName.equals(user.getFirstName()) || !lastName.equals(user.getLastName())) {
                user.setFirstName(firstName);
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


    private boolean validateIfUserExistsBeforeSave(String email, String username) {
        if (email == null && username == null) {
            return false;
        }
        return userRepository.existsByEmailOrUsernameAndIsDeletedFalse(email, username);
    }

}
