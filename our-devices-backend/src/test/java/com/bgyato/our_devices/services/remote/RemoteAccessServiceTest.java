package com.bgyato.our_devices.services.remote;

import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class RemoteAccessServiceTest {

    private final ObjectMapper json = new ObjectMapper();
    private final MeshCentralClient client = mock(MeshCentralClient.class);
    private final MeshCentralClient.Session session = mock(MeshCentralClient.Session.class);
    private final IUserRepository users = mock(IUserRepository.class);
    private final IDeviceRepository devices = mock(IDeviceRepository.class);
    private final RemoteAccessService service = new RemoteAccessService(client, users, devices);
    private final List<ObjectNode> sent = new ArrayList<>();
    private final UserEntity jane = UserEntity.builder().id("u1").username("jane").oidcSubject("7").build();

    /** Respuestas de MeshCentral por acción. */
    private final java.util.Map<String, String> replies = new java.util.HashMap<>();

    @BeforeEach
    void setUp() {
        when(client.configured()).thenReturn(true);
        when(client.publicUrl()).thenReturn("https://remote.example");
        when(client.open()).thenReturn(session);
        when(session.command(any())).thenAnswer(i -> json.createObjectNode().put("action", (String) i.getArgument(0)));
        when(session.request(any())).thenAnswer(i -> {
            ObjectNode command = i.getArgument(0);
            sent.add(command);
            return json.readTree(replies.getOrDefault(command.path("action").asText(), "{}"));
        });
        when(users.findByIdAndIsDeletedFalse("u1")).thenReturn(Optional.of(jane));
        when(users.findById("u1")).thenAnswer(i -> Optional.of(jane));
        when(users.save(any())).thenAnswer(i -> i.getArgument(0));
        replies.put("createmesh", "{\"result\":\"ok\",\"meshid\":\"mesh//G1@x$y\"}");
        replies.put("meshes", "{\"meshes\":[]}");
        replies.put("addmeshuser", "{\"success\":1}");
    }

    private List<String> actions() {
        return sent.stream().map(c -> c.path("action").asText()).toList();
    }

    @Test
    void createsTheUsersGroupOnceAndBuildsTheAgentUrl() {
        RemoteAccessService.AgentInfo agent = service.agentFor("u1");

        assertEquals("mesh//G1@x$y", jane.getMeshGroupId());
        assertEquals("https://remote.example/meshagents?id=4&meshid=G1%40x%24y&installflags=0", agent.downloadUrl());
        assertEquals("Our Devices · jane", agent.groupName());
        verify(users).save(jane);

        // La segunda vez el grupo existe: no se crea otro.
        replies.put("meshes", "{\"meshes\":[{\"_id\":\"mesh//G1@x$y\"}]}");
        sent.clear();
        service.agentFor("u1");
        assertFalse(actions().contains("createmesh"));
    }

    @Test
    void grantsControlRightsButNotGroupAdministration() {
        service.agentFor("u1");

        ObjectNode add = sent.stream().filter(c -> "addmeshuser".equals(c.path("action").asText())).findFirst().orElseThrow();
        assertEquals("user//~oidc:7", add.path("userids").get(0).asText());
        long rights = add.path("meshadmin").asLong();
        assertEquals(8, rights & 8, "remote control");
        assertEquals(0, rights & (1 | 2), "no edit group / manage users");
        assertEquals(0, rights & 0x00080000, "no guest sharing");
    }

    @Test
    void asksToSignInFirstWhenTheMeshCentralAccountDoesNotExistYet() {
        replies.put("addmeshuser", "{\"success\":0,\"failed\":1,\"result\":\"Unknown user ~oidc:7\"}");
        when(devices.findByIdAndIsDeletedFalse("d1")).thenReturn(Optional.of(device("JANE-PC")));

        RemoteAccessService.RemoteSession remote = service.sessionFor("d1", "u1");

        assertTrue(remote.needsLogin());
        assertEquals("https://remote.example", remote.url());
    }

    @Test
    void opensTheDeviceFoundByItsWindowsName() {
        replies.put("meshes", "{\"meshes\":[{\"_id\":\"mesh//G1@x$y\"}]}");
        jane.setMeshGroupId("mesh//G1@x$y");
        replies.put("nodes", "{\"nodes\":{\"mesh//G1@x$y\":[{\"_id\":\"node//other\",\"name\":\"LAPTOP\"},"
                + "{\"_id\":\"node//N$1@\",\"name\":\"jane-pc\"}]}}");
        when(devices.findByIdAndIsDeletedFalse("d1")).thenReturn(Optional.of(device("JANE-PC")));

        RemoteAccessService.RemoteSession remote = service.sessionFor("d1", "u1");

        assertFalse(remote.needsLogin());
        // Tal cual: MeshCentral ignora gotonode si lleva "%" (y abre el escritorio sin equipo).
        assertEquals("https://remote.example/?gotonode=N$1@&viewmode=11", remote.url());
    }

    @Test
    void reportsWhenTheAgentHasNotConnectedYet() {
        replies.put("nodes", "{\"nodes\":{}}");
        when(devices.findByIdAndIsDeletedFalse("d1")).thenReturn(Optional.of(device("JANE-PC")));

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> service.sessionFor("d1", "u1"));
        assertEquals(HttpStatus.CONFLICT, e.getStatusCode());
    }

    @Test
    void cannotOpenSomeoneElsesDevice() {
        when(devices.findByIdAndIsDeletedFalse("d1")).thenReturn(Optional.of(device("JANE-PC")));

        assertThrows(com.bgyato.our_devices.exceptions.commons.EntityNotFoundException.class,
                () -> service.sessionFor("d1", "intruder"));
        verify(client, never()).open();
    }

    @Test
    void isUnavailableWithoutConfiguration() {
        when(client.configured()).thenReturn(false);

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> service.agentFor("u1"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, e.getStatusCode());
    }

    private DeviceEntity device(String hostname) {
        return DeviceEntity.builder().id("d1").name("PC").hostname(hostname).user(jane).build();
    }

}
