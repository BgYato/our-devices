package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.models.entities.OidcLogoutEntity;
import com.bgyato.our_devices.repositories.IOidcLogoutRepository;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OidcBackchannelLogoutService {

    private final JwtDecoder logoutTokenDecoder;
    private final IOidcLogoutRepository logoutRepository;

    public OidcBackchannelLogoutService(
            @Qualifier("backchannelLogoutDecoder") JwtDecoder logoutTokenDecoder,
            IOidcLogoutRepository logoutRepository) {
        this.logoutTokenDecoder = logoutTokenDecoder;
        this.logoutRepository = logoutRepository;
    }

    @Transactional
    public void logout(String logoutToken) {
        Jwt jwt = logoutTokenDecoder.decode(logoutToken);
        long issuedAt = jwt.getIssuedAt().getEpochSecond();
        OidcLogoutEntity logout = logoutRepository.findById(jwt.getSubject())
                .orElseGet(() -> OidcLogoutEntity.builder().subject(jwt.getSubject()).revokedAt(issuedAt).build());
        logout.setRevokedAt(Math.max(logout.getRevokedAt(), issuedAt));
        logoutRepository.save(logout);
    }
}