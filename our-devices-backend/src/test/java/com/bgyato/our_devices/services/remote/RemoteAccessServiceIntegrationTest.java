package com.bgyato.our_devices.services.remote;

import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@SpringBootTest
/** Con entidades reales: el dueño del equipo es LAZY y no hay open-in-view (antes daba 500). */
class RemoteAccessServiceIntegrationTest {
    @Autowired IUserRepository users;
    @Autowired IDeviceRepository devices;
    @Autowired RemoteAccessService service;
    @MockitoBean MeshCentralClient client;

    @Test
    void opensTheDeviceOfARealOwnerOutsideATransaction() {
        ObjectMapper json = new ObjectMapper();
        UserEntity owner = users.save(UserEntity.builder().password("x").email("owner@example.com").username("owner").oidcSubject("9").firstName("A").lastName("B").build());
        DeviceEntity pc = new DeviceEntity();
        pc.setName("PC"); pc.setHostname("OWNER-PC"); pc.setUser(owner);
        pc = devices.save(pc);

        MeshCentralClient.Session session = mock(MeshCentralClient.Session.class);
        when(client.configured()).thenReturn(true);
        when(client.publicUrl()).thenReturn("https://remote.example");
        when(client.open()).thenReturn(session);
        when(session.command(any())).thenAnswer(i -> json.createObjectNode().put("action", (String) i.getArgument(0)));
        when(session.request(any())).thenAnswer(i -> switch (((com.fasterxml.jackson.databind.node.ObjectNode) i.getArgument(0)).path("action").asText()) {
            case "createmesh" -> json.readTree("{\"result\":\"ok\",\"meshid\":\"mesh//G\"}");
            case "addmeshuser" -> json.readTree("{\"success\":1}");
            case "nodes" -> json.readTree("{\"nodes\":{\"mesh//G\":[{\"_id\":\"node//N\",\"name\":\"owner-pc\"}]}}");
            default -> json.readTree("{\"meshes\":[]}");
        });
        assertEquals("https://remote.example/?gotonode=N&viewmode=11", service.sessionFor(pc.getId(), owner.getId()).url());
    }
}
