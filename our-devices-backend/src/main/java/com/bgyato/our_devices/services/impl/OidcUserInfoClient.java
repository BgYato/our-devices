package com.bgyato.our_devices.services.impl;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.Map;

@Component
public class OidcUserInfoClient {

    private final RestClient restClient;
    private final String userInfoUri;

    public OidcUserInfoClient(
            RestClient.Builder restClientBuilder,
            @Value("${auth.oidc.userinfo-uri}") String userInfoUri) {
        this.restClient = restClientBuilder.build();
        this.userInfoUri = userInfoUri;
    }

    public Map<String, Object> getProfile(Jwt jwt) {
        try {
            Map<String, Object> profile = restClient.get()
                    .uri(userInfoUri)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + jwt.getTokenValue())
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() { });
            if (profile == null) throw new AccessDeniedException("Auth no devolvió el perfil OIDC.");
            return profile;
        } catch (RestClientResponseException exception) {
            if (exception.getStatusCode().value() == 401 || exception.getStatusCode().value() == 403) {
                throw new AccessDeniedException("Auth rechazó el access token para consultar el perfil.");
            }
            throw exception;
        }
    }
}