package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.OidcLogoutEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface IOidcLogoutRepository extends JpaRepository<OidcLogoutEntity, String> {
}