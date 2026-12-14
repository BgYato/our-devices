package com.bgyato.our_devices.models.entities;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.UuidGenerator;

import java.util.Date;

@Entity
@Table(name = "users_entity")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserEntity {

    @Id
    @UuidGenerator
    private String id;

    @Column(unique = true)
    private String username;

    private String firstName;

    private String lastName;

    @Column(unique = true)
    private String email;

    @Column(nullable = false)
    private String password;

    @Column(name = "oidc_subject", unique = true)
    private String oidcSubject;

    /** Grupo de MeshCentral con los equipos de este usuario (acceso remoto); se crea al primer uso. */
    @Column(name = "mesh_group_id", length = 160)
    private String meshGroupId;

    @Column(name = "is_deleted",columnDefinition = "BOOLEAN DEFAULT FALSE")
    private boolean isDeleted = false;

    @Temporal(TemporalType.TIMESTAMP)
    private Date dateCreation;

    @Temporal(TemporalType.TIMESTAMP)
    private Date updatedAt;

    @PreUpdate
    protected void onUpdate() {
        updatedAt = new Date();
    }

    @PrePersist
    protected void onCreate() {
        dateCreation = new Date();
    }
}
