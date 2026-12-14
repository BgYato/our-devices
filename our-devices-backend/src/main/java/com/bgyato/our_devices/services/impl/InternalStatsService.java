package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.models.dto.internal.InternalStatsDTO;
import com.bgyato.our_devices.models.dto.internal.ReportsHealthDTO;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import com.bgyato.our_devices.repositories.IDeviceTelemetryRepository;
import com.bgyato.our_devices.repositories.IUserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Estadísticas agregadas que consulta el panel de servicios. */
@Service
public class InternalStatsService {

    static final int LOW_BATTERY_PERCENT = 20;
    public static final String STATUS_UP = "UP";
    public static final String STATUS_STALE = "STALE";
    public static final String STATUS_NO_DEVICES = "NO_DEVICES";
    private static final String UNTYPED = "Sin tipo";
    /** La ventana más larga de {@link DeviceServiceImpl#resolveStatus}: fuera de ella, offline. */
    private static final Duration PRESENCE_WINDOW = Duration.ofMinutes(45);

    private final IDeviceRepository deviceRepository;
    private final IDeviceTelemetryRepository telemetryRepository;
    private final IUserRepository userRepository;
    private final long maxSilenceMinutes;
    private final Clock clock;

    @Autowired
    public InternalStatsService(IDeviceRepository deviceRepository,
                                IDeviceTelemetryRepository telemetryRepository,
                                IUserRepository userRepository,
                                @Value("${app.stats.max-silence-minutes:180}") long maxSilenceMinutes) {
        this(deviceRepository, telemetryRepository, userRepository, maxSilenceMinutes, Clock.systemUTC());
    }

    InternalStatsService(IDeviceRepository deviceRepository,
                         IDeviceTelemetryRepository telemetryRepository,
                         IUserRepository userRepository,
                         long maxSilenceMinutes,
                         Clock clock) {
        this.deviceRepository = deviceRepository;
        this.telemetryRepository = telemetryRepository;
        this.userRepository = userRepository;
        this.maxSilenceMinutes = Math.max(1, maxSilenceMinutes);
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public InternalStatsDTO stats() {
        Instant now = clock.instant();
        long total = deviceRepository.countByIsDeletedFalse();

        long online = 0;
        long background = 0;
        for (Object[] row : deviceRepository.findPresenceSince(Date.from(now.minus(PRESENCE_WINDOW)))) {
            boolean flaggedOnline = Boolean.TRUE.equals(row[0]);
            boolean isBackground = Boolean.TRUE.equals(row[1]);
            Instant lastSeen = row[2] instanceof Date date ? date.toInstant() : null;
            String status = DeviceServiceImpl.resolveStatus(flaggedOnline, isBackground, lastSeen, now);
            if (DeviceServiceImpl.STATUS_ONLINE.equals(status)) online++;
            else if (DeviceServiceImpl.STATUS_BACKGROUND.equals(status)) background++;
        }

        Map<String, Long> byType = new LinkedHashMap<>();
        for (Object[] row : deviceRepository.countByType()) {
            String name = row[0] == null ? UNTYPED : String.valueOf(row[0]);
            byType.merge(name, ((Number) row[1]).longValue(), Long::sum);
        }

        Instant day = now.minus(Duration.ofDays(1));
        InternalStatsDTO.Devices devices = new InternalStatsDTO.Devices(
                total,
                online,
                background,
                Math.max(0, total - online - background),
                deviceRepository.countReportedSince(Date.from(now.minus(Duration.ofHours(1)))),
                deviceRepository.countReportedSince(Date.from(day)),
                telemetryRepository.countLowBatterySince(day, LOW_BATTERY_PERCENT),
                byType
        );
        return new InternalStatsDTO(now, userRepository.countByIsDeletedFalse(), devices, lastReportAt());
    }

    @Transactional(readOnly = true)
    public ReportsHealthDTO reportsHealth() {
        Instant now = clock.instant();
        Instant last = lastReportAt();
        if (last == null) {
            return new ReportsHealthDTO(STATUS_NO_DEVICES, null, null, maxSilenceMinutes);
        }
        long silence = Math.max(0, Duration.between(last, now).toMinutes());
        String status = silence > maxSilenceMinutes ? STATUS_STALE : STATUS_UP;
        return new ReportsHealthDTO(status, last, silence, maxSilenceMinutes);
    }

    private Instant lastReportAt() {
        return deviceRepository.findLatestLastSeen().map(Date::toInstant).orElse(null);
    }
}
