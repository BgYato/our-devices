package com.bgyato.our_devices.models.dto.user;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Actualización parcial del perfil: los campos nulos no se modifican.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class UsersUpdateDTO {
    @Size(min = 3, max = 30, message = "El nombre de usuario debe tener entre 3 y 30 caracteres.")
    @Pattern(regexp = "^\\s*[A-Za-z0-9._-]+\\s*$", message = "El usuario solo puede incluir letras, números, punto, guion y guion bajo.")
    private String username;
    @Size(min = 1, max = 80, message = "El nombre debe tener entre 1 y 80 caracteres.")
    private String firstName;
    @Size(min = 1, max = 80, message = "El apellido debe tener entre 1 y 80 caracteres.")
    private String lastName;
    @Email(message = "Ingresa un correo electrónico válido.")
    @Size(max = 254, message = "El correo electrónico es demasiado largo.")
    private String email;
}
