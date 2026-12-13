package com.bgyato.our_devices.config;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class UserEmailNullableMigration implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;

    @Override
    public void run(ApplicationArguments args) {
        String nullable = jdbcTemplate.queryForObject(
                "SELECT IS_NULLABLE FROM information_schema.columns " +
                        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users_entity' AND COLUMN_NAME = 'email'",
                String.class);
        if ("NO".equalsIgnoreCase(nullable)) {
            jdbcTemplate.execute("ALTER TABLE users_entity MODIFY COLUMN email VARCHAR(255) NULL");
        }
    }
}