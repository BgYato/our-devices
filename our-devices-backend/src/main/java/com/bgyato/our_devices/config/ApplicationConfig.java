package com.bgyato.our_devices.config;

import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@Configuration
@RequiredArgsConstructor
public class ApplicationConfig {

    private final IUserRepository userRepository;

    /** Correos con rol ADMIN, separados por coma (variable APP_ADMIN_EMAILS). */
    @Value("${app.admin-emails:}")
    private String adminEmails;

    /**
     * El principal es el id local del usuario, no su correo: una Cuenta bgyato puede no tener
     * correo, y el id no cambia aunque el correo se edite en auth.
     */
    @Bean
    public UserDetailsService userDetailsService() {
        return userId -> {
            UserEntity user = userRepository.findByIdAndIsDeletedFalse(userId).orElseThrow(
                    () -> new UsernameNotFoundException("El usuario no existe o está desactivado.")
            );

            String email = user.getEmail() == null ? null : user.getEmail().toLowerCase(Locale.ROOT);
            String[] roles = email != null && adminEmailSet().contains(email)
                    ? new String[]{"USER", "ADMIN"}
                    : new String[]{"USER"};

            return org.springframework.security.core.userdetails.User.builder()
                    .username(user.getId())
                    .password(user.getPassword() == null ? "" : user.getPassword())
                    .roles(roles)
                    .build();
        };
    }

    private Set<String> adminEmailSet() {
        return Arrays.stream(adminEmails.split(","))
                .map(email -> email.trim().toLowerCase(Locale.ROOT))
                .filter(email -> !email.isEmpty())
                .collect(Collectors.toSet());
    }
}
