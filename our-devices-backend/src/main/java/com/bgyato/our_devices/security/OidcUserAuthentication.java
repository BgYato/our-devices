package com.bgyato.our_devices.security;

import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Usuario local autenticado con un access token de Cuenta bgyato.
 *
 * <p>No se usa UsernamePasswordAuthenticationToken porque Spring borra sus credenciales al
 * terminar la autenticación, y {@code /users/me} necesita el token para consultar userinfo.
 */
public class OidcUserAuthentication extends AbstractAuthenticationToken {

    private final UserDetails principal;
    private final Jwt token;

    public OidcUserAuthentication(UserDetails principal, Jwt token) {
        super(principal.getAuthorities());
        this.principal = principal;
        this.token = token;
        setAuthenticated(true);
    }

    @Override
    public UserDetails getPrincipal() {
        return principal;
    }

    @Override
    public Jwt getCredentials() {
        return token;
    }

    @Override
    public String getName() {
        return principal.getUsername();
    }
}
