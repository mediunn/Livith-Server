import { webcrypto } from 'crypto';

if (!(global as any).crypto) {
  (global as any).crypto = webcrypto;
}
import './instrument';
import './tracing';
import { NestFactory } from '@nestjs/core';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import cookieParser from 'cookie-parser';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import session from 'express-session';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { ExternalApiMetricsService } from './metrics/external-api-metrics.service';
import { HttpService } from '@nestjs/axios';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const apiMetrics = app.get(ExternalApiMetricsService);
  apiMetrics.attach(app.get(HttpService).axiosRef);

  // Winston을 NestJS 기본 로거로 교체
  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));

  app.enableShutdownHooks();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      exceptionFactory: (errors) => {
        // errors는 ValidationError[] 타입
        const messages = errors
          .map((err) => {
            if (err.constraints) {
              return Object.values(err.constraints);
            }
            return [];
          })
          .flat();
        return new BadRequestException(messages.join(', ')); // 배열을 문자열로 합침
      },
    }),
  );
  app.use(cookieParser());
  app.useGlobalFilters(new GlobalExceptionFilter());

  app.use(
    session({
      secret: process.env.SESSION_SECRET || 'default_secret',
      resave: false,
      saveUninitialized: false,
      cookie: {
        maxAge: 1000 * 60 * 60 * 24, // 1일
        secure: process.env.NODE_ENV === 'production',
        // 애플 웹 로그인 콜백은 appleid.apple.com → 서버 cross-site POST(form_post)라
        // Lax(브라우저 기본값)면 세션 쿠키가 빠져 nonce 검증이 실패한다.
        // SameSite=None은 Secure 필수 → HTTPS(production)에서만 적용, 그 외는 Lax 유지.
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      },
    }),
  );
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.set('trust proxy', 1);

  const config = new DocumentBuilder()
    .setTitle('Livith API 문서')
    .setDescription('Livith API 문서입니다.')
    .setVersion('6.0')
    .addBearerAuth() // JWT 인증 추가
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    ignoreGlobalPrefix: false,
  });
  SwaggerModule.setup('api-docs', app, document);

  const defaultAllowedOrigins = [
    'http://localhost:5173',
    'https://www.livith.site',
    'https://staging.livith.site',
  ];

  const allowedOrigins = Array.from(
    new Set(
      (process.env.FRONTEND_URLS?.split(',') ?? [])
        .map((origin) => origin?.trim())
        .filter((origin): origin is string =>
          Boolean(origin && origin.length > 0),
        ),
    ),
  );

  //cors 설정
  app.enableCors({
    origin: allowedOrigins.length ? allowedOrigins : defaultAllowedOrigins,
    credentials: true, // 자격 정보 허용
  });

  const server = await app.listen(process.env.PORT || 4000);

  // 앞단 프록시(ALB 기본 60초)의 idle 타임아웃보다 길어야 닫힌 연결 재사용으로 인한 502가 안 생김
  const keepAliveTimeoutMs = Number(
    process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS ?? 65_000,
  );
  server.keepAliveTimeout = keepAliveTimeoutMs;
  server.headersTimeout = keepAliveTimeoutMs + 1_000;

  //직접 호출
  // const openApiService = app.get(OpenApiService);
  // await openApiService.handleDailyUpdate();

  // const concertService = app.get(ConcertSchedulerService);
  // await concertService.handleSortedIndexUpdate();
}
bootstrap();
