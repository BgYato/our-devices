package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.PasswordDTO;
import com.bgyato.our_devices.models.dto.user.UsersCreateDTO;
import com.bgyato.our_devices.models.dto.user.UsersResponseDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdateDTO;
import com.bgyato.our_devices.models.dto.user.UsersUpdatePasswordDTO;
import com.bgyato.our_devices.services.interfaces.IUserService;
import jakarta.validation.Valid;
import lombok.AllArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.*;

/**
 * Endpoints de cuenta. Todas las operaciones (salvo el registro) actúan sobre el
 * usuario autenticado; nunca se acepta un id de usuario desde el cliente.
 */
@RestController
@RequestMapping("/users")
@AllArgsConstructor
public class UserController {

    private final IUserService userService;

    @PostMapping("")
    public ResponseEntity<UsersResponseDTO> saveUser(@Valid @RequestBody UsersCreateDTO usersCreateDTO) {
        return ResponseEntity.status(HttpStatus.CREATED).body(userService.saveUser(usersCreateDTO));
    }

    @GetMapping("/me")
    public ResponseEntity<UsersResponseDTO> getCurrentUser(Authentication authentication) {
        Object principal = authentication.getPrincipal();
        if (principal instanceof Jwt jwt) {
            return ResponseEntity.ok(userService.getCurrentUser(jwt));
        }
        if (principal instanceof UserDetails user) {
            return ResponseEntity.ok(userService.getCurrentUser(user.getUsername()));
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No se reconoce la sesión autenticada.");
    }

    @PutMapping("/me")
    public ResponseEntity<UsersResponseDTO> updateCurrentUser(@Valid @RequestBody UsersUpdateDTO usersUpdateDTO,
                                                              Authentication authentication) {
        UserDetails user = requireLocalUser(authentication);
        return ResponseEntity.ok(userService.updateUser(user.getUsername(), usersUpdateDTO));
    }

    @PutMapping("/me/password")
    public ResponseEntity<Void> updateCurrentUserPassword(@Valid @RequestBody UsersUpdatePasswordDTO passwordDTO,
                                                          Authentication authentication) {
        UserDetails user = requireLocalUser(authentication);
        userService.updatePasswordUser(user.getUsername(), passwordDTO);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/me")
    public ResponseEntity<Void> deleteCurrentUser(@Valid @RequestBody PasswordDTO passwordDTO,
                                                  Authentication authentication) {
        UserDetails user = requireLocalUser(authentication);
        userService.deleteUser(user.getUsername(), passwordDTO);
        return ResponseEntity.noContent().build();
    }

    private static UserDetails requireLocalUser(Authentication authentication) {
        if (authentication.getPrincipal() instanceof UserDetails user) {
            return user;
        }
        throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "La cuenta se administra desde Cuenta bgyato."
        );
    }
}
