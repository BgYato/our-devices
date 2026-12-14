package com.bgyato.our_devices.services.alerts;

import com.bgyato.our_devices.models.entities.AlertSettingsEntity;
import com.bgyato.our_devices.models.entities.UserEntity;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/** Correo por SMTP. Disponible si hay {@code SPRING_MAIL_HOST} y {@code APP_ALERTS_MAIL_FROM}. */
@Component
public class EmailAlertChannel implements AlertChannel {

    private final ObjectProvider<JavaMailSender> mailSender;
    private final String host;
    private final String from;

    public EmailAlertChannel(ObjectProvider<JavaMailSender> mailSender,
                             @Value("${spring.mail.host:}") String host,
                             @Value("${app.alerts.mail-from:}") String from) {
        this.mailSender = mailSender;
        this.host = host;
        this.from = from;
    }

    @Override
    public String name() {
        return "email";
    }

    @Override
    public boolean available() {
        // compose pasa SPRING_MAIL_HOST vacío si no se configuró: eso también cuenta como "sin correo".
        return StringUtils.hasText(host) && StringUtils.hasText(from) && mailSender.getIfAvailable() != null;
    }

    @Override
    public boolean enabledFor(AlertSettingsEntity settings, UserEntity user) {
        return available() && settings.isEmailEnabled() && StringUtils.hasText(user.getEmail());
    }

    @Override
    public void send(AlertSettingsEntity settings, UserEntity user, AlertMessage message) {
        SimpleMailMessage mail = new SimpleMailMessage();
        mail.setFrom(from);
        mail.setTo(user.getEmail());
        mail.setSubject(message.subject());
        mail.setText(message.text() + "\n\nPuedes cambiar o desactivar estas alertas en Mi cuenta de OurDevices.");
        mailSender.getObject().send(mail);
    }
}
