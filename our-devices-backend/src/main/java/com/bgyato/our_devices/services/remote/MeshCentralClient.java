package com.bgyato.our_devices.services.remote;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Cliente mínimo de la API de control de MeshCentral ({@code /control.ashx}, el mismo websocket que
 * usa meshctrl), con la cuenta de servicio y por la red interna de Docker.
 */
@Slf4j
@Component
public class MeshCentralClient {

    private static final Duration TIMEOUT = Duration.ofSeconds(15);

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String internalUrl;
    private final String publicUrl;
    private final String user;
    private final String password;

    public MeshCentralClient(
            ObjectMapper objectMapper,
            @Value("${app.remote.meshcentral.internal-url:}") String internalUrl,
            @Value("${app.remote.meshcentral.public-url:}") String publicUrl,
            @Value("${app.remote.meshcentral.service-user:ourdevices-service}") String user,
            @Value("${app.remote.meshcentral.service-password:}") String password) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
        this.internalUrl = trimSlash(internalUrl);
        this.publicUrl = trimSlash(publicUrl);
        this.user = user;
        this.password = password;
    }

    /** Hay servidor de MeshCentral configurado (URL interna, pública y credenciales). */
    public boolean configured() {
        return StringUtils.hasText(internalUrl) && StringUtils.hasText(publicUrl)
                && StringUtils.hasText(user) && StringUtils.hasText(password);
    }

    /** URL pública (https://remote.bgyato.com), la que ven el navegador y los agentes. */
    public String publicUrl() {
        return publicUrl;
    }

    /** Abre una sesión de control; ciérrala con try-with-resources. */
    public Session open() {
        if (!configured()) {
            throw new MeshCentralException("El acceso remoto no está configurado en el servidor.");
        }
        String auth = encode(user) + "," + encode(password);
        URI uri = URI.create(internalUrl.replaceFirst("^http", "ws") + "/control.ashx");
        Session session = new Session();
        try {
            WebSocket socket = httpClient.newWebSocketBuilder()
                    .header("x-meshauth", auth)
                    .connectTimeout(TIMEOUT)
                    .buildAsync(uri, session)
                    .get(TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            session.socket = socket;
            return session;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new MeshCentralException("Se interrumpió la conexión con MeshCentral.", e);
        } catch (ExecutionException | TimeoutException e) {
            throw new MeshCentralException("No se pudo conectar con el servidor de acceso remoto.", e);
        }
    }

    private static String encode(String value) {
        return Base64.getEncoder().encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }

    private static String trimSlash(String value) {
        return value == null ? "" : value.trim().replaceAll("/+$", "");
    }

    /** Una conexión de control: envía órdenes y espera la respuesta con el mismo responseid/tag. */
    public class Session implements WebSocket.Listener, AutoCloseable {

        private final Map<String, CompletableFuture<JsonNode>> pending = new ConcurrentHashMap<>();
        private final StringBuilder partial = new StringBuilder();
        private volatile WebSocket socket;
        private volatile String closeCause;

        /**
         * Envía {@code command} y devuelve la respuesta. MeshCentral responde con {@code responseid}
         * a casi todo, pero a {@code meshes} con {@code tag}: se ponen los dos.
         */
        public JsonNode request(ObjectNode command) {
            String id = UUID.randomUUID().toString();
            command.put("responseid", id);
            command.put("tag", id);
            CompletableFuture<JsonNode> future = new CompletableFuture<>();
            pending.put(id, future);
            try {
                socket.sendText(objectMapper.writeValueAsString(command), true);
                return future.get(TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new MeshCentralException("Se interrumpió la petición a MeshCentral.", e);
            } catch (ExecutionException e) {
                throw e.getCause() instanceof MeshCentralException mce ? mce
                        : new MeshCentralException("MeshCentral rechazó la petición.", e.getCause());
            } catch (TimeoutException e) {
                throw new MeshCentralException("MeshCentral no respondió a tiempo.", e);
            } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
                throw new MeshCentralException("No se pudo preparar la petición a MeshCentral.", e);
            } finally {
                pending.remove(id);
            }
        }

        public ObjectNode command(String action) {
            return objectMapper.createObjectNode().put("action", action);
        }

        @Override
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            partial.append(data);
            if (last) {
                String text = partial.toString();
                partial.setLength(0);
                handle(text);
            }
            webSocket.request(1);
            return null;
        }

        private void handle(String text) {
            JsonNode message;
            try {
                message = objectMapper.readTree(text);
            } catch (Exception e) {
                return;
            }
            if ("close".equals(message.path("action").asText())) {
                // Credenciales incorrectas o cuenta bloqueada: noauth, locked...
                closeCause = message.path("cause").asText("desconocida");
                failAll(new MeshCentralException(
                        "MeshCentral cerró la sesión de servicio (" + closeCause + "). Revisa MESHCENTRAL_SERVICE_PASSWORD."));
                return;
            }
            for (String key : new String[]{"responseid", "tag"}) {
                String id = message.path(key).asText(null);
                CompletableFuture<JsonNode> future = id == null ? null : pending.get(id);
                if (future != null) {
                    future.complete(message);
                    return;
                }
            }
        }

        @Override
        public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            failAll(new MeshCentralException("La conexión con MeshCentral se cerró"
                    + (closeCause != null ? " (" + closeCause + ")" : "") + "."));
            return null;
        }

        @Override
        public void onError(WebSocket webSocket, Throwable error) {
            log.warn("Error en la conexión con MeshCentral: {}", error.toString());
            failAll(new MeshCentralException("Falló la conexión con MeshCentral.", error));
        }

        private void failAll(MeshCentralException error) {
            pending.values().forEach(future -> future.completeExceptionally(error));
        }

        @Override
        public void close() {
            WebSocket current = socket;
            if (current != null && !current.isOutputClosed()) {
                current.sendClose(WebSocket.NORMAL_CLOSURE, "").orTimeout(2, TimeUnit.SECONDS).exceptionally(e -> null);
            }
        }
    }
}
