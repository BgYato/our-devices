package com.bgyato.our_devices.config;

import com.bgyato.our_devices.filter.DeviceTokenAuthenticationFilter;
import com.bgyato.our_devices.filter.JwtAuthenticationFilter;
import com.bgyato.our_devices.models.entities.OidcLogoutEntity;
import com.bgyato.our_devices.repositories.IOidcLogoutRepository;
import com.bgyato.our_devices.security.SecurityErrorResponder;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.proc.DefaultJOSEObjectTypeVerifier;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtIssuerValidator;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import java.util.Collections;
import java.util.List;
import java.util.Map;

@Configuration
@RequiredArgsConstructor
public class OPSecurityConfig {

    private static final String BACKCHANNEL_EVENT = "http://schemas.openid.net/event/backchannel-logout";

    private final DeviceTokenAuthenticationFilter deviceTokenAuthenticationFilter;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final AuthenticationProvider authProvider;
    private final SecurityErrorResponder securityErrorResponder;
    private final IOidcLogoutRepository oidcLogoutRepository;

    @Value("${app.cors.allowed-origins:http://localhost:5173}")
    private String allowedOrigins;

    @Bean
    @Primary
    public JwtDecoder jwtDecoder(
            @Value("${auth.oidc.issuer}") String issuer,
            @Value("${auth.oidc.audience}") String audience,
            @Value("${auth.oidc.jwks-uri}") String jwksUri) {
        String normalizedIssuer = issuer.replaceAll("/+$", "");
        NimbusJwtDecoder decoder = NimbusJwtDecoder
                .withJwkSetUri(jwksUri)
                .jwsAlgorithm(SignatureAlgorithm.RS256)
                .jwtProcessorCustomizer(processor -> processor.setJWSTypeVerifier(
                        new DefaultJOSEObjectTypeVerifier<>(new JOSEObjectType("at+jwt"))))
                .build();
        OAuth2TokenValidator<Jwt> audienceValidator = jwt -> jwt.getAudience().contains(audience)
                ? OAuth2TokenValidatorResult.success()
                : OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Token audience does not match this application", null));
        OAuth2TokenValidator<Jwt> accessTokenValidator = jwt -> "at+jwt".equals(jwt.getHeaders().get("typ"))
                ? OAuth2TokenValidatorResult.success()
                : OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "An OIDC access token is required", null));
        OAuth2TokenValidator<Jwt> revocationValidator = jwt -> {
            String subject = jwt.getSubject();
            if (subject == null || subject.isBlank()) {
                return OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Token subject is missing", null));
            }
            OidcLogoutEntity logout = oidcLogoutRepository.findById(subject).orElse(null);
            return logout == null || jwt.getIssuedAt() != null
                    && jwt.getIssuedAt().getEpochSecond() > logout.getRevokedAt()
                    ? OAuth2TokenValidatorResult.success()
                    : OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "The OIDC session has been logged out", null));
        };
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                new JwtTimestampValidator(),
                new JwtIssuerValidator(normalizedIssuer),
                audienceValidator,
                accessTokenValidator,
                revocationValidator));
        return decoder;
    }

    @Bean("backchannelLogoutDecoder")
    public JwtDecoder backchannelLogoutDecoder(
            @Value("${auth.oidc.issuer}") String issuer,
            @Value("${auth.oidc.audience}") String audience,
            @Value("${auth.oidc.jwks-uri}") String jwksUri) {
        String normalizedIssuer = issuer.replaceAll("/+$", "");
        NimbusJwtDecoder decoder = NimbusJwtDecoder
                .withJwkSetUri(jwksUri)
                .jwsAlgorithm(SignatureAlgorithm.RS256)
                .jwtProcessorCustomizer(processor -> processor.setJWSTypeVerifier(
                        new DefaultJOSEObjectTypeVerifier<>(new JOSEObjectType("logout+jwt"))))
                .build();
        OAuth2TokenValidator<Jwt> audienceValidator = jwt -> jwt.getAudience().contains(audience)
                ? OAuth2TokenValidatorResult.success()
                : OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Invalid logout audience", null));
        OAuth2TokenValidator<Jwt> logoutValidator = jwt -> {
            Map<String, Object> events = jwt.getClaimAsMap("events");
            boolean valid = "logout+jwt".equals(jwt.getHeaders().get("typ"))
                    && events != null && events.containsKey(BACKCHANNEL_EVENT)
                    && jwt.getSubject() != null && jwt.getId() != null
                    && jwt.getIssuedAt() != null && jwt.getClaim("nonce") == null;
            return valid
                    ? OAuth2TokenValidatorResult.success()
                    : OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "Invalid logout token", null));
        };
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                new JwtTimestampValidator(),
                new JwtIssuerValidator(normalizedIssuer),
                audienceValidator,
                logoutValidator));
        return decoder;
    }

    @Bean
    public BearerTokenResolver bearerTokenResolver() {
        DefaultBearerTokenResolver resolver = new DefaultBearerTokenResolver();
        return request -> Boolean.TRUE.equals(
                request.getAttribute(JwtAuthenticationFilter.LEGACY_AUTHENTICATED_ATTRIBUTE))
                ? null : resolver.resolve(request);
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .csrf(AbstractHttpConfigurer::disable)
                .cors(corsCustomizer -> corsCustomizer.configurationSource(new CorsConfigurationSource() {
                    @Override
                    public CorsConfiguration getCorsConfiguration(HttpServletRequest request) {
                        CorsConfiguration config = new CorsConfiguration();
                        config.setAllowedOrigins(List.of(allowedOrigins.split("\\s*,\\s*")));
                        config.setAllowedMethods(Collections.singletonList("*"));
                        config.setAllowCredentials(true);
                        config.setAllowedHeaders(Collections.singletonList("*"));
                        config.setExposedHeaders(List.of("Authorization"));
                        config.setMaxAge(3600L);
                        return config;
                    }
                }))
                .authorizeHttpRequests(request -> request
                        .requestMatchers(HttpMethod.POST, "/users").permitAll()
                        .requestMatchers("/auth/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/actuator/health").permitAll()
                        .requestMatchers(HttpMethod.GET, "/internal/stats", "/internal/reports-health").permitAll()
                        .requestMatchers(HttpMethod.GET, "/device-types", "/device-types/**").authenticated()
                        .requestMatchers("/device-types", "/device-types/**").hasRole("ADMIN")
                        .anyRequest().authenticated()
                )
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(securityErrorResponder.authenticationEntryPoint())
                        .accessDeniedHandler(securityErrorResponder.accessDeniedHandler())
                )
                .authenticationProvider(authProvider)
                .oauth2ResourceServer(oauth2 -> oauth2
                        .bearerTokenResolver(bearerTokenResolver())
                        .jwt(Customizer.withDefaults()))
                .addFilterBefore(deviceTokenAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}
