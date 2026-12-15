package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.exceptions.commons.InvalidFieldFormatException;
import com.bgyato.our_devices.models.dto.device.DeviceHeartbeatDTO;
import com.bgyato.our_devices.models.dto.device.DeviceRouteResponseDTO;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceLocationPointEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceLocationPointRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.bgyato.our_devices.services.interfaces.IDeviceService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/** Con MySQL real: los heartbeats guardan el recorrido con filtro, y se lee y borra por dueño. */
@SpringBootTest
class LocationHistoryServiceIntegrationTest {
    @Autowired IUserRepository users;
    @Autowired IDeviceRepository devices;
    @Autowired IDeviceLocationPointRepository points;
    @Autowired IDeviceService deviceService;
    @Autowired LocationHistoryService service;

    private UserEntity user(String name) {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        return users.save(UserEntity.builder().password("x").email(name + suffix + "@example.com")
                .username(name + suffix).oidcSubject(suffix).firstName("A").lastName("B").build());
    }

    private static DeviceHeartbeatDTO at(double latitude, double longitude, Double accuracy) {
        DeviceHeartbeatDTO heartbeat = new DeviceHeartbeatDTO();
        heartbeat.setLocationSharingEnabled(true);
        heartbeat.setLatitude(latitude);
        heartbeat.setLongitude(longitude);
        heartbeat.setLocationAccuracyMeters(accuracy);
        return heartbeat;
    }

    @Test
    void heartbeatsBuildTheRouteAndOnlyTheOwnerReadsOrDeletesIt() {
        UserEntity owner = user("owner");
        UserEntity stranger = user("stranger");
        DeviceEntity phone = new DeviceEntity();
        phone.setName("Phone");
        phone.setHostname("phone-" + owner.getId());
        phone.setUser(owner);
        phone = devices.save(phone);
        String id = phone.getId();

        deviceService.heartbeat(at(4.6000, -74.0800, 20.0), id, owner.getId());
        deviceService.heartbeat(at(4.6001, -74.0801, 20.0), id, owner.getId());   // ~15 m: no se guarda
        deviceService.heartbeat(at(4.6100, -74.0800, 5000.0), id, owner.getId()); // precisión de ciudad: no
        deviceService.heartbeat(at(4.6050, -74.0800, 30.0), id, owner.getId());   // ~550 m: sí

        DeviceHeartbeatDTO hidden = at(4.7, -74.1, 10.0);
        hidden.setLocationSharingEnabled(false);
        deviceService.heartbeat(hidden, id, owner.getId());                        // sin compartir: no

        DeviceRouteResponseDTO route = service.getRoute(id, owner.getId(), null, null);
        assertEquals(2, route.points().size());
        assertEquals(4.6000, route.points().get(0).latitude());
        assertEquals(4.6050, route.points().get(1).latitude());
        assertEquals(30, route.retentionDays());

        Instant now = Instant.now();
        assertTrue(service.getRoute(id, owner.getId(), now.minus(Duration.ofDays(3)), now.minus(Duration.ofDays(2)))
                .points().isEmpty());
        assertThrows(InvalidFieldFormatException.class,
                () -> service.getRoute(id, owner.getId(), now.minus(Duration.ofDays(8)), now));
        assertThrows(EntityNotFoundException.class, () -> service.getRoute(id, stranger.getId(), null, null));
        assertThrows(EntityNotFoundException.class, () -> service.deleteRoute(id, stranger.getId()));

        // Lo que pasa de la retención se depura.
        points.save(DeviceLocationPointEntity.builder().device(phone).capturedAt(now.minus(Duration.ofDays(31)))
                .latitude(1.0).longitude(1.0).build());
        service.purgeExpired();
        assertEquals(2, service.getRoute(id, owner.getId(), now.minus(Duration.ofDays(7)), null).points().size());

        assertEquals(2, service.deleteRoute(id, owner.getId()));
        assertTrue(service.getRoute(id, owner.getId(), null, null).points().isEmpty());
    }
}
