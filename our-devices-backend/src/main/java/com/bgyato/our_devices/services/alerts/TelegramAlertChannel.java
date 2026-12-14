package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;

import java.util.Map;

/**
 * Telegram con un bot propio ({@code APP_ALERTS_TELEGRAM_BOT_TOKEN}). El usuario escribe al bot
 * y pega su chat ID en Mi cuenta; un bot solo puede escribir a quien le habló primero.
 */
@Component
public class TelegramAlertChannel implements AlertChannel {

    private final RestClient restClient;
    private final String botToken;
    private final String apiUrl;

    public TelegramAlertChannel(RestClient.Builder restClientBuilder,
                                @Value("${app.alerts.telegram.bot-token:}") String botToken,
                                @Value("${app.alerts.telegram.api-url:https://api.telegram.org}") String apiUrl) {
        this.restClient = restClientBuilder.build();
        this.botToken = botToken;
        this.apiUrl = apiUrl.replaceAll("/+$", "");
    }

    @Override
    public String name() {
        return "telegram";
    }

    @Override
    public boolean available() {
        return StringUtils.hasText(botToken);
    }

    @Override
    public boolean enabledFor(AlertSettingsEntity settings, UserEntity user) {
        return available() && StringUtils.hasText(settings.getTelegramChatId());
    }

    @Override
    public void send(AlertSettingsEntity settings, UserEntity user, AlertMessage message) {
        restClient.post()
                .uri(apiUrl + "/bot" + botToken + "/sendMessage")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "chat_id", settings.getTelegramChatId(),
                        "text", message.text(),
                        "disable_web_page_preview", true))
                .retrieve()
                .toBodilessEntity();
    }
}
