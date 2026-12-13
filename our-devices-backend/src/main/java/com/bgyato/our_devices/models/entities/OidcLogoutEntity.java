package com.bgyato.our_devices.models.entities;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "oidc_logout_state")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OidcLogoutEntity {

    @Id
    private String subject;

    @Column(nullable = false)
    private long revokedAt;
}