package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.commons.constants.security.SecurityConstants;
import com.bgyato.our_devices.exceptions.commons.JwtTokenErrorException;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Function;

@Service
public class JwtServiceImpl {

    private static final int MIN_KEY_BYTES = 32;

    private final SecretKey signingKey;

    /**
     * La clave se lee de {@code app.jwt.key} (variable de entorno {@code JWT_KEY}).
     * No hay valor por defecto: sin una clave válida la aplicación no arranca.
     */
    public JwtServiceImpl(@Value("${app.jwt.key:}") String jwtKey) {
        this.signingKey = buildKey(jwtKey);
    }

    static SecretKey buildKey(String jwtKey) {
        if (jwtKey == null || jwtKey.isBlank()) {
            throw new IllegalStateException(
                    "JWT_KEY no está configurada. Define una clave aleatoria Base64 de al menos 32 bytes.");
        }
        byte[] keyBytes;
        try {
            keyBytes = Decoders.BASE64.decode(jwtKey.trim());
        } catch (RuntimeException e) {
            throw new IllegalStateException("JWT_KEY no es Base64 válido.", e);
        }
        if (keyBytes.length < MIN_KEY_BYTES) {
            throw new IllegalStateException("JWT_KEY debe tener al menos 32 bytes decodificados.");
        }
        return Keys.hmacShaKeyFor(keyBytes);
    }

    public String getToken(UserDetails user) {
        return getToken(new HashMap<>(), user);
    }

    public String getToken(Map<String, Object> extraClaims, UserDetails user) {
        Date now = new Date();

        return Jwts
                .builder()
                .setClaims(extraClaims)
                .subject(SecurityConstants.JWT_SUBJECT)
                .issuer(SecurityConstants.JWT_ISSUES)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + SecurityConstants.JWT_EXPIRATION_TIME))
                .signWith(signingKey)
                .compact();
    }

    public String getEmailFromToken(String token) {
        return getClaim(token, claims -> claims.get("email", String.class));
    }

    public boolean isTokenValid(String token, UserDetails userDetails) {
        final String username = getEmailFromToken(token);
        return username != null && username.equals(userDetails.getUsername()) && !isTokenExpired(token);
    }


    private Claims getAllClaims(String token) {
        try {
            return Jwts
                    .parser()
                    .verifyWith(signingKey)
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
        } catch (ExpiredJwtException e) {
            throw new JwtTokenErrorException("El token expiró.");
        } catch (JwtException | IllegalArgumentException e) {
            throw new JwtTokenErrorException("El token no es válido.");
        }
    }

    public <T> T getClaim(String token, Function<Claims, T> claimsResolver) {
        final Claims claims = getAllClaims(token);
        return claimsResolver.apply(claims);
    }

    private Date getExpiration(String token) {
        return getClaim(token, Claims::getExpiration);
    }

    private boolean isTokenExpired(String token) {
        return getExpiration(token).before(new Date());
    }

}
