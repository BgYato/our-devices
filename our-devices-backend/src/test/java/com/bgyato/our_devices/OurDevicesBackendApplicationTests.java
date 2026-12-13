package com.bgyato.our_devices;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.boot.test.context.SpringBootTest;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest
class OurDevicesBackendApplicationTests {

	@Autowired
	private JdbcTemplate jdbcTemplate;

	@Test
	void contextLoads() {
	}

	@Test
	void emailColumnAllowsOidcUsersWithoutEmail() {
		String nullable = jdbcTemplate.queryForObject(
				"SELECT IS_NULLABLE FROM information_schema.columns " +
						"WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users_entity' AND COLUMN_NAME = 'email'",
				String.class);
		assertEquals("YES", nullable);
	}

}
