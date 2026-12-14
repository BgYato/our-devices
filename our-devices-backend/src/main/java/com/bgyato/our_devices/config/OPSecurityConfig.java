package com.bgyato.our_devices.config;

import com.bgyato.our_devices.filter.DeviceTokenAuthenticationFilter;
import com.bgyato.our_devices.filter.JwtAuthenticationFilter;
import com.bgyato.our_devices.security.SecurityErrorResponder;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import java.util.Collections;
import java.util.List;


@Configuration
@RequiredArgsConstructor
public class OPSecurityConfig {

    private final DeviceTokenAuthenticationFilter deviceTokenAuthenticationFilter;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final AuthenticationProvider authProvider;
    private final SecurityErrorResponder securityErrorResponder;

    @Value("${app.cors.allowed-origins:http://localhost:5173}")
    private String allowedOrigins;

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
                        // Salud sin detalles (show-details: never) para el panel de servicios.
                        .requestMatchers(HttpMethod.GET, "/actuator/health").permitAll()
                        // Los protege su propia credencial (APP_STATS_TOKEN), que valida el controlador.
                        .requestMatchers(HttpMethod.GET, "/internal/stats", "/internal/reports-health").permitAll()
                        // El catálogo de tipos es global: cualquiera lo lee, solo ADMIN lo modifica.
                        .requestMatchers(HttpMethod.GET, "/device-types", "/device-types/**").authenticated()
                        .requestMatchers("/device-types", "/device-types/**").hasRole("ADMIN")
                        .anyRequest().authenticated()
                )
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(securityErrorResponder.authenticationEntryPoint())
                        .accessDeniedHandler(securityErrorResponder.accessDeniedHandler())
                )
                .authenticationProvider(authProvider)
                // Credencial del agente (Authorization: Device ...) y JWT de usuario (Bearer ...):
                // cada filtro ignora el esquema del otro.
                .addFilterBefore(deviceTokenAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

}
