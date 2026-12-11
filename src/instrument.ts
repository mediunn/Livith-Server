import * as Sentry from '@sentry/nestjs';

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    release: process.env.SENTRY_RELEASE,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
    sendDefaultPii: false,
    // 트레이싱은 tracing.ts 의 OpenTelemetry NodeSDK(Tempo)가 담당한다.
    // Sentry가 OTel 전역 TracerProvider를 먼저 등록하면 NodeSDK 등록이 실패해 Tempo 트레이스가 끊기므로 건너뛴다.
    skipOpenTelemetrySetup: true,
  });
}
