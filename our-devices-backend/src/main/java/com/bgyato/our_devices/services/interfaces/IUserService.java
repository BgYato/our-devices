package com.bgyato.our_devices.services.interfaces;

import com.bgyato.our_devices.models.dto.PasswordDTO;
import com.bgyato.our_devices.models.dto.user.UsersCreateDTO;
import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdateDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdatePasswordDTO;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Los métodos que reciben {@code email} actúan sobre el usuario autenticado
 * identificado por ese correo (el principal de Spring Security).
 */
public interface IUserService {

    UsersResponseDTO saveUser(UsersCreateDTO userCreateDTO);
    UsersResponseDTO getUserById(String id);
    UsersResponseDTO getCurrentUser(String email);
    UsersResponseDTO getCurrentUser(Jwt jwt);
    UsersResponseDTO updateUser(String email, UsersUpdateDTO userUpdateDTO);
    void updatePasswordUser(String email, UsersUpdatePasswordDTO usersUpdatePasswordDTO);
    void deleteUser(String email, PasswordDTO password);
}
