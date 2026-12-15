package com.bgyato.our_devices.services.remote;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Acceso remoto con MeshCentral. Cada usuario tiene su propio grupo de equipos, creado por la
 * cuenta de servicio; su cuenta de MeshCentral (la de Cuenta bgyato, {@code ~oidc:<sub>}) recibe
 * permisos de control sobre ese grupo, pero no de administración. Así nadie ve equipos ajenos.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RemoteAccessService {

    /** Agente de MeshCentral para Windows de 64 bits. */
    static final int WINDOWS_X64_AGENT = 4;
    /** Tipo de grupo "administrado con agente". */
    static final int AGENT_GROUP = 2;
    /**
     * Permisos del dueño sobre su grupo: administrar y controlar sus equipos (escritorio, terminal,
     * archivos, consola, encender, desinstalar el agente...) sin editar el grupo, gestionar
     * usuarios, compartir con invitados ni usar los archivos del servidor.
     */
    /** Ids de MeshCentral (base64 con @ y $ en lugar de + y /): van tal cual en la URL. */
    private static final java.util.regex.Pattern MESH_ID = java.util.regex.Pattern.compile("^[A-Za-z0-9@$]+$");
    static final long OWNER_RIGHTS = 4L | 8 | 16 | 64 | 128 | 16384 | 32768 | 131072 | 262144 | 1048576;

    private final MeshCentralClient meshCentral;
    private final IUserRepository userRepository;
    private final IDeviceRepository deviceRepository;

    public record AgentInfo(String downloadUrl, String groupName, String serverUrl) { }

    public record RemoteSession(String url, boolean needsLogin, String description) { }

    /** Instalador del agente para el grupo del usuario (lo crea si hace falta). */
    public AgentInfo agentFor(String userId) {
        requireConfigured();
        UserEntity user = findUser(userId);
        try (MeshCentralClient.Session session = meshCentral.open()) {
            String meshId = ensureGroup(session, user);
            grantOwner(session, user, meshId);
            String download = meshCentral.publicUrl() + "/meshagents?id=" + WINDOWS_X64_AGENT
                    + "&meshid=" + URLEncoder.encode(shortId(meshId), StandardCharsets.UTF_8) + "&installflags=0";
            return new AgentInfo(download, groupName(user), meshCentral.publicUrl());
        }
    }

    /** Enlace para abrir el escritorio remoto de un equipo del usuario. */
    public RemoteSession sessionFor(String deviceId, String userId) {
        requireConfigured();
        DeviceEntity device = deviceRepository.findByIdAndIsDeletedFalse(deviceId)
                .filter(owned -> owned.getUser().getId().equals(userId))
                .orElseThrow(() -> new EntityNotFoundException("Dispositivo no encontrado."));
        // El dueño del equipo es LAZY y aquí no hay transacción (open-in-view=false): se carga aparte.
        UserEntity user = findUser(userId);
        try (MeshCentralClient.Session session = meshCentral.open()) {
            String meshId = ensureGroup(session, user);
            if (!grantOwner(session, user, meshId)) {
                // Su cuenta de MeshCentral se crea la primera vez que entra con Cuenta bgyato.
                return new RemoteSession(meshCentral.publicUrl(), true,
                        "Entra una vez al acceso remoto con tu Cuenta bgyato y vuelve a pulsar Conectar.");
            }
            String nodeId = findNode(session, meshId, device);
            if (nodeId == null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Este equipo aún no aparece en el acceso remoto: activa el acceso remoto en su cliente "
                                + "de Our Devices y espera a que el agente se conecte.");
            }
            String node = shortId(nodeId);
            // Sin codificar: MeshCentral descarta los parámetros de la URL que llevan "%" (los ids traen @ y $).
            if (!MESH_ID.matcher(node).matches()) {
                throw new MeshCentralException("MeshCentral devolvió un identificador de equipo inesperado.");
            }
            return new RemoteSession(meshCentral.publicUrl() + "/?gotonode=" + node + "&viewmode=11", false, null);
        }
    }

    // ---- MeshCentral ----

    /** Id del grupo del usuario; si no existe (o lo borraron en MeshCentral) lo crea y lo guarda. */
    synchronized String ensureGroup(MeshCentralClient.Session session, UserEntity user) {
        // Se relee: otra petición pudo crear el grupo mientras esta esperaba.
        UserEntity fresh = userRepository.findById(user.getId()).orElse(user);
        String current = fresh.getMeshGroupId();
        if (StringUtils.hasText(current) && groupExists(session, current)) {
            user.setMeshGroupId(current);
            return current;
        }
        ObjectNode create = session.command("createmesh")
                .put("meshname", groupName(fresh))
                .put("meshtype", AGENT_GROUP)
                .put("desc", "Equipos de " + label(fresh) + " en Our Devices. Lo administra Our Devices.");
        JsonNode response = session.request(create);
        String meshId = response.path("meshid").asText(null);
        if (!"ok".equals(response.path("result").asText()) || meshId == null) {
            throw new MeshCentralException("No se pudo crear el grupo de acceso remoto: "
                    + response.path("result").asText("sin respuesta"));
        }
        fresh.setMeshGroupId(meshId);
        userRepository.save(fresh);
        user.setMeshGroupId(meshId);
        log.info("Grupo de acceso remoto creado para el usuario {}", fresh.getId());
        return meshId;
    }

    private boolean groupExists(MeshCentralClient.Session session, String meshId) {
        JsonNode meshes = session.request(session.command("meshes")).path("meshes");
        for (JsonNode mesh : meshes) {
            if (meshId.equals(mesh.path("_id").asText())) {
                return true;
            }
        }
        return false;
    }

    /**
     * Da al usuario permisos sobre su grupo. Devuelve false si su cuenta de MeshCentral aún no
     * existe (no ha entrado nunca) o no tiene identidad de Cuenta bgyato.
     */
    boolean grantOwner(MeshCentralClient.Session session, UserEntity user, String meshId) {
        if (!StringUtils.hasText(user.getOidcSubject())) {
            return false;
        }
        String meshUserId = "user//~oidc:" + user.getOidcSubject();
        ObjectNode add = session.command("addmeshuser").put("meshid", meshId).put("meshadmin", OWNER_RIGHTS);
        add.putArray("userids").add(meshUserId);
        JsonNode response = session.request(add);
        return response.path("success").asInt(0) > 0;
    }

    /** Nodo del grupo cuyo nombre (el de Windows) coincide con el equipo. */
    private String findNode(MeshCentralClient.Session session, String meshId, DeviceEntity device) {
        JsonNode response = session.request(session.command("nodes").put("meshid", meshId));
        JsonNode nodes = response.path("nodes").path(meshId);
        for (String candidate : new String[]{device.getHostname(), device.getName()}) {
            if (!StringUtils.hasText(candidate)) {
                continue;
            }
            String wanted = candidate.trim().toLowerCase(Locale.ROOT);
            for (JsonNode node : nodes) {
                String name = node.path("name").asText("").toLowerCase(Locale.ROOT);
                String host = node.path("host").asText("").toLowerCase(Locale.ROOT);
                if (wanted.equals(name) || wanted.equals(host)) {
                    return node.path("_id").asText(null);
                }
            }
        }
        return null;
    }

    // ---- Utilidades ----

    private void requireConfigured() {
        if (!meshCentral.configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "El acceso remoto no está configurado en el servidor.");
        }
    }

    private UserEntity findUser(String userId) {
        return userRepository.findByIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new EntityNotFoundException("No se encontró al usuario."));
    }

    /** "mesh//abc" o "node//abc" -> "abc", como lo piden las URL de MeshCentral. */
    static String shortId(String id) {
        int slash = id.lastIndexOf('/');
        return slash >= 0 ? id.substring(slash + 1) : id;
    }

    static String groupName(UserEntity user) {
        return "Our Devices · " + label(user);
    }

    private static String label(UserEntity user) {
        if (StringUtils.hasText(user.getUsername())) {
            return user.getUsername();
        }
        return StringUtils.hasText(user.getEmail()) ? user.getEmail() : user.getId();
    }
}
