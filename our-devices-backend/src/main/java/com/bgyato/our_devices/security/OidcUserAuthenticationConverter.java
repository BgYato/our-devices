package com.bgyato.our_devices.security;

import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.bgyato.our_devices.services.interfaces.IUserService;
import lombok.RequiredArgsConstructor;
import org.springframework.core.convert.converter.Converter;
import org.springframework.lang.NonNull;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

/**
 * Convierte un access token de Cuenta bgyato (ya validado) en el usuario local de Our Devices.
 *
 * <p>Los controladores trabajan con el {@link UserDetails} local (principal = correo, roles
 * USER/ADMIN), igual que con las credenciales de agente. El {@link Jwt} queda como credencial
 * para quien necesite el token, p. ej. {@code /users/me} para sincronizar el perfil.
 *
 * <p>La primera vez que llega un {@code sub} desconocido se crea o vincula la cuenta local
 * consultando userinfo; después basta una búsqueda por {@code oidc_subject}.
 */
@Component
@RequiredArgsConstructor
public class OidcUserAuthenticationConverter implements Converter<Jwt, AbstractAuthenticationToken> {

    private final IUserRepository userRepository;
    private final IUserService userService;
    private final UserDetailsService userDetailsService;

    @Override
    public AbstractAuthenticationToken convert(@NonNull Jwt jwt) {
        try {
            UserEntity user = userRepository.findByOidcSubject(jwt.getSubject()).orElse(null);
            if (user == null) {
                userService.getCurrentUser(jwt);
                user = userRepository.findByOidcSubject(jwt.getSubject())
                        .orElseThrow(() -> new DisabledException("No se pudo vincular la cuenta."));
            }
            if (user.isDeleted()) {
                throw new DisabledException("La cuenta está desactivada.");
            }
            UserDetails details = userDetailsService.loadUserByUsername(user.getEmail());
            return UsernamePasswordAuthenticationToken.authenticated(details, jwt, details.getAuthorities());
        } catch (AccessDeniedException | UsernameNotFoundException exception) {
            // Dentro del filtro de bearer solo las AuthenticationException se traducen a 401.
            throw new DisabledException(exception.getMessage(), exception);
        }
    }
}
