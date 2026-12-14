package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.UserEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface IUserRepository extends JpaRepository<UserEntity, String> {

    // Buscar por email
    Optional<UserEntity> findByEmailAndIsDeletedFalse(String email);

    Optional<UserEntity> findByEmail(String email);

    Optional<UserEntity> findByOidcSubject(String oidcSubject);

    // Buscar por username (opcional si decides usarlo)
    Optional<UserEntity> findByUsernameAndIsDeletedFalse(String username);

    // Buscar por id
    Optional<UserEntity> findByIdAndIsDeletedFalse(String id);

    // Verificar existencia por email
    boolean existsByEmailOrUsernameAndIsDeletedFalse(String email, String username);

    boolean existsByEmailAndIsDeletedFalse(String email);

    boolean existsByUsernameAndIsDeletedFalse(String username);

    boolean existsByUsername(String username);

    long countByIsDeletedFalse();
}
