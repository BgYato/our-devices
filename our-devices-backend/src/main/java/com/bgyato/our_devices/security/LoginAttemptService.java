package com.bgyato.our_devices.security;

import com.bgyato.our_devices.exceptions.commons.TooManyRequestsException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Limita los intentos fallidos de inicio de sesión, en memoria, por cuenta y por IP.
 * <p>
 * Al superar el máximo de fallos dentro de la ventana, la clave queda bloqueada durante
 * el mismo tiempo de la ventana. Un login correcto reinicia el contador de la cuenta.
 * Al ser en memoria se reinicia con la aplicación y no se comparte entre instancias,
 * lo cual es suficiente para un despliegue de una sola instancia.
 */
@Service
public class LoginAttemptService {

    private static final int MAX_TRACKED_KEYS = 10_000;

    private final int maxFailuresPerAccount;
    private final int maxFailuresPerIp;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Attempts> attempts = new ConcurrentHashMap<>();

    @Autowired
    public LoginAttemptService(@Value("${app.login.max-failures-per-account:5}") int maxFailuresPerAccount,
                               @Value("${app.login.max-failures-per-ip:20}") int maxFailuresPerIp,
                               @Value("${app.login.window-minutes:15}") long windowMinutes) {
        this(maxFailuresPerAccount, maxFailuresPerIp, Duration.ofMinutes(windowMinutes), Clock.systemUTC());
    }

    LoginAttemptService(int maxFailuresPerAccount, int maxFailuresPerIp, Duration window, Clock clock) {
        this.maxFailuresPerAccount = maxFailuresPerAccount;
        this.maxFailuresPerIp = maxFailuresPerIp;
        this.window = window;
        this.clock = clock;
    }

    /** Lanza {@link TooManyRequestsException} si la cuenta o la IP están bloqueadas. */
    public void checkAllowed(String identifier, String ip) {
        Instant now = clock.instant();
        long wait = Math.max(remainingBlock(accountKey(identifier), now), remainingBlock(ipKey(ip), now));
        if (wait > 0) {
            throw new TooManyRequestsException(
                    "Demasiados intentos fallidos. Intenta de nuevo en " + Math.max(1, (wait + 59) / 60) + " minuto(s).",
                    wait);
        }
    }

    public void recordFailure(String identifier, String ip) {
        Instant now = clock.instant();
        if (attempts.size() > MAX_TRACKED_KEYS) {
            attempts.values().removeIf(a -> a.isExpired(now));
        }
        register(accountKey(identifier), maxFailuresPerAccount, now);
        register(ipKey(ip), maxFailuresPerIp, now);
    }

    public void recordSuccess(String identifier) {
        attempts.remove(accountKey(identifier));
    }

    private void register(String key, int maxFailures, Instant now) {
        attempts.compute(key, (k, current) -> {
            Attempts a = (current == null || current.isExpired(now)) ? new Attempts(now) : current;
            a.failures++;
            if (a.failures >= maxFailures) {
                a.blockedUntil = now.plus(window);
            }
            return a;
        });
    }

    private long remainingBlock(String key, Instant now) {
        Attempts a = attempts.get(key);
        if (a == null || a.blockedUntil == null || !a.blockedUntil.isAfter(now)) {
            return 0;
        }
        return Duration.between(now, a.blockedUntil).toSeconds() + 1;
    }

    private static String accountKey(String identifier) {
        return "account:" + (identifier == null ? "" : identifier.trim().toLowerCase(Locale.ROOT));
    }

    private static String ipKey(String ip) {
        return "ip:" + (ip == null ? "unknown" : ip);
    }

    private final class Attempts {
        private final Instant windowStart;
        private int failures;
        private Instant blockedUntil;

        private Attempts(Instant windowStart) {
            this.windowStart = windowStart;
        }

        private boolean isExpired(Instant now) {
            boolean windowOver = !windowStart.plus(window).isAfter(now);
            boolean blockOver = blockedUntil == null || !blockedUntil.isAfter(now);
            return windowOver && blockOver;
        }
    }
}
