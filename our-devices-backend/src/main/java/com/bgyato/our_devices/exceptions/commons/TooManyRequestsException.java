package com.bgyato.our_devices.exceptions.commons;

import lombok.Getter;

@Getter
public class TooManyRequestsException extends BaseException {
    private final long retryAfterSeconds;

    public TooManyRequestsException(String message, long retryAfterSeconds) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
