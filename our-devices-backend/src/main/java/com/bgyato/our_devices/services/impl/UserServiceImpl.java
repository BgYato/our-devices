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
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.Locale;

@Service
@AllArgsConstructor
public class UserServiceImpl implements IUserService {

    private final IUserRepository userRepository;
    private final ModelMapper modelMapper;
    private final PasswordEncoder passwordEncoder;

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
