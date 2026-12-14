package com.bgyato.our_devices.repositories;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface IAlertSettingsRepository extends JpaRepository<AlertSettingsEntity, String> {

    @Query("select s from AlertSettingsEntity s where s.offlineEnabled = true or s.lowBatteryEnabled = true")
    List<AlertSettingsEntity> findWithAnyRuleEnabled();
}
