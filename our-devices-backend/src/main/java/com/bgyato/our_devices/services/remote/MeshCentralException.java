package com.bgyato.our_devices.services.remote;

/** Fallo al hablar con MeshCentral; el mensaje se puede mostrar al usuario. */
public class MeshCentralException extends RuntimeException {

    public MeshCentralException(String message) {
        super(message);
    }

    public MeshCentralException(String message, Throwable cause) {
        super(message, cause);
    }
}
