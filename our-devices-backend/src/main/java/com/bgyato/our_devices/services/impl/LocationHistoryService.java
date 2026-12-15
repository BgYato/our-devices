package com.bgyato.our_devices.services.impl;

import com.bgyato.our_devices.exceptions.commons.EntityNotFoundException;
import com.bgyato.our_devices.exceptions.commons.InvalidFieldFormatException;
import com.bgyato.our_devices.models.dto.device.DeviceHeartbeatDTO;
import com.bgyato.our_devices.models.dto.device.DeviceRouteResponseDTO;
import com.bgyato.our_devices.models.entities.DeviceEntity;
import com.bgyato.our_devices.models.entities.DeviceLocationPointEntity;
import com.bgyato.our_devices.repositories.IDeviceLocationPointRepository;
import com.bgyato.our_devices.repositories.IDeviceRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

/**
 * Recorrido de los dispositivos: guarda puntos de ubicación (con filtro, no en cada heartbeat),
 * los devuelve por rango de fechas y los borra a los 30 días o cuando el dueño lo pide.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class LocationHistoryService {

    static final Duration RETENTION = Duration.ofDays(30);
    /** Un rango pedido no puede superar esto (un día es lo normal; una semana, el máximo). */
    static final Duration MAX_RANGE = Duration.ofDays(7);
    /** Se guarda un punto si se movió al menos esto desde el anterior... */
    static final double MIN_DISTANCE_METERS = 50;
    /** ...o si pasó este tiempo (así un teléfono quieto deja constancia de dónde estuvo). */
    static final Duration MIN_INTERVAL = Duration.ofMinutes(10);
    /** Posiciones peores que esto (una ciudad entera) no sirven para dibujar un recorrido. */
    static final double MAX_ACCURACY_METERS = 1_500;

    private final IDeviceLocationPointRepository pointRepository;
    private final IDeviceRepository deviceRepository;

    /** Se llama en cada heartbeat, después de aplicar la ubicación. */
    public void record(DeviceEntity device, DeviceHeartbeatDTO heartbeat, Instant now) {
        if (!Boolean.TRUE.equals(heartbeat.getLocationSharingEnabled())
                || heartbeat.getLatitude() == null || heartbeat.getLongitude() == null) {
            return;
        }
        Double accuracy = heartbeat.getLocationAccuracyMeters();
        if (accuracy != null && accuracy > MAX_ACCURACY_METERS) {
            return;
        }
        var last = pointRepository.findFirstByDevice_IdOrderByCapturedAtDesc(device.getId());
        if (last.isPresent()) {
            DeviceLocationPointEntity previous = last.get();
            boolean recent = previous.getCapturedAt().isAfter(now.minus(MIN_INTERVAL));
            double moved = distanceMeters(previous.getLatitude(), previous.getLongitude(),
                    heartbeat.getLatitude(), heartbeat.getLongitude());
            if (recent && moved < MIN_DISTANCE_METERS) {
                return;
            }
        }
        pointRepository.save(DeviceLocationPointEntity.builder()
                .device(device)
                .capturedAt(now)
                .latitude(heartbeat.getLatitude())
                .longitude(heartbeat.getLongitude())
                .accuracyMeters(accuracy)
                .background(Boolean.TRUE.equals(heartbeat.getBackground()))
                .build());
    }

    @Transactional(readOnly = true)
    public DeviceRouteResponseDTO getRoute(String deviceId, String userId, Instant from, Instant to) {
        ownedDevice(deviceId, userId);
        Instant now = Instant.now();
        Instant end = to == null || to.isAfter(now) ? now : to;
        Instant start = from == null ? end.minus(Duration.ofDays(1)) : from;
        if (!start.isBefore(end)) {
            throw new InvalidFieldFormatException("El inicio del rango debe ser anterior al final.");
        }
        // Margen de un minuto: "los últimos 7 días" pedidos desde la web llegan un instante antes que "ahora".
        if (Duration.between(start, end).compareTo(MAX_RANGE.plusMinutes(1)) > 0) {
            throw new InvalidFieldFormatException("El rango no puede superar 7 días.");
        }
        var points = pointRepository
                .findByDevice_IdAndCapturedAtGreaterThanEqualAndCapturedAtLessThanOrderByCapturedAtAsc(
                        deviceId, start, end)
                .stream()
                .map(point -> new DeviceRouteResponseDTO.Point(point.getCapturedAt(), point.getLatitude(),
                        point.getLongitude(), point.getAccuracyMeters(), point.isBackground()))
                .toList();
        return new DeviceRouteResponseDTO(start, end, (int) RETENTION.toDays(), points);
    }

    /** Borra todo el recorrido guardado del dispositivo. Devuelve cuántos puntos se borraron. */
    @Transactional
    public int deleteRoute(String deviceId, String userId) {
        ownedDevice(deviceId, userId);
        return pointRepository.deleteByDeviceId(deviceId);
    }

    /** Corre a diario a las 3:40 (hora del servidor), después de depurar el historial de métricas. */
    @Scheduled(cron = "0 40 3 * * *")
    @Transactional
    public void purgeExpired() {
        int deleted = pointRepository.deleteCapturedBefore(Instant.now().minus(RETENTION));
        log.info("Recorridos depurados: {} puntos antiguos eliminados.", deleted);
    }

    private DeviceEntity ownedDevice(String deviceId, String userId) {
        return deviceRepository.findByIdAndIsDeletedFalse(deviceId)
                .filter(owned -> owned.getUser().getId().equals(userId))
                .orElseThrow(() -> new EntityNotFoundException("Dispositivo no encontrado."));
    }

    /** Distancia en metros entre dos coordenadas (haversine). */
    static double distanceMeters(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double h = Math.pow(Math.sin(dLat / 2), 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.pow(Math.sin(dLon / 2), 2);
        return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
    }
}
