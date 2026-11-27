package com.bgyato.our_devices.controllers;

import com.bgyato.our_devices.models.dto.device_type.DeviceTypeResponseDTO;
import com.bgyato.our_devices.models.dto.device_type.DeviceTypeSaveDTO;
import com.bgyato.our_devices.services.interfaces.IDeviceTypeService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/device-types")
@RequiredArgsConstructor
public class DeviceTypeController {

    private final IDeviceTypeService deviceTypeService;

    @PostMapping
    public ResponseEntity<DeviceTypeResponseDTO> createType(@Valid @RequestBody DeviceTypeSaveDTO type) {
        return ResponseEntity.status(HttpStatus.CREATED).body(deviceTypeService.create(type));
    }

    @GetMapping
    public ResponseEntity<List<DeviceTypeResponseDTO>> getAllTypes() {
        return ResponseEntity.status(HttpStatus.OK).body(deviceTypeService.getAll());
    }

    @GetMapping("/{id}")
    public ResponseEntity<DeviceTypeResponseDTO> getTypeById(@PathVariable String id) {
        return ResponseEntity.status(HttpStatus.OK).body(deviceTypeService.findById(id));
    }

    @GetMapping("/name/{name}")
    public ResponseEntity<DeviceTypeResponseDTO> getTypeByName(@PathVariable String name) {
        return ResponseEntity.status(HttpStatus.OK).body(deviceTypeService.findByName(name));
    }

    @PutMapping("/{id}")
    public ResponseEntity<DeviceTypeResponseDTO> updateType(@PathVariable String id, @Valid @RequestBody DeviceTypeSaveDTO type) {
        return ResponseEntity.ok(deviceTypeService.update(id, type));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteType(@PathVariable String id) {
        deviceTypeService.delete(id);
        return ResponseEntity.status(HttpStatus.OK).build();
    }
}
