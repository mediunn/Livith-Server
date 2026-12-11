## 🛠️ Tech Stack

### 🧩 Backend
![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=flat&logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat&logo=prisma&logoColor=white)

### 🗄️ Database
![AWS RDS](https://img.shields.io/badge/AWS%20RDS-527FFF?style=flat&logo=amazon-rds&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-4479A1?style=flat&logo=mysql&logoColor=white)
![Meilisearch](https://img.shields.io/badge/Meilisearch-FF5CAA?style=flat&logo=meilisearch&logoColor=white)

### 🔔 Notification
![Firebase](https://img.shields.io/badge/Firebase-FFCA28?style=flat&logo=firebase&logoColor=black)

### ☁️ Infrastructure / DevOps
![AWS EC2](https://img.shields.io/badge/AWS%20EC2-FF9900?style=flat&logo=amazon-ec2&logoColor=white)
![AWS Lambda](https://img.shields.io/badge/AWS%20Lambda-FF9900?style=flat&logo=aws-lambda&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-009639?style=flat&logo=nginx&logoColor=white)
![Amazon EventBridge](https://img.shields.io/badge/Amazon%20EventBridge-FF4F8B?style=flat&logo=amazon-eventbridge&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-2088FF?style=flat&logo=github-actions&logoColor=white)

### 🧪 Testing
![Jest](https://img.shields.io/badge/Jest-C21325?style=flat&logo=jest&logoColor=white)
![k6](https://img.shields.io/badge/k6-7D64FF?style=flat&logo=k6&logoColor=white)

### 📊 Monitoring
![Prometheus](https://img.shields.io/badge/Prometheus-E6522C?style=flat&logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-F46800?style=flat&logo=grafana&logoColor=white)
![Loki](https://img.shields.io/badge/Loki-F5A623?style=flat&logo=grafana&logoColor=white)
![Tempo](https://img.shields.io/badge/Tempo-6C63FF?style=flat&logo=grafana&logoColor=white)
![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-000000?style=flat&logo=opentelemetry&logoColor=white)
![Sentry](https://img.shields.io/badge/Sentry-362D59?style=flat&logo=sentry&logoColor=white)



## **⚙️ Initial settings**

1. 저장소 클론
   ```
   git clone
   ```
2. 패키지 설치
   ```
   npm install
   ```
3. `.env` 파일 생성 및 환경 변수 설정 (아래 [환경 변수](#-환경-변수) 참고)
4. Prisma 클라이언트 생성 및 로컬 DB 마이그레이션
   ```
   npx prisma generate
   npx prisma migrate dev
   ```
5. 개발 서버 실행
   ```
   npm run start:dev
   ```
   - 포트: `PORT` (기본 4000)
   - Swagger: `http://localhost:{PORT}/api-docs`
   - 헬스체크: `GET /health`

### 🔑 환경 변수

| 분류 | 키 |
|------|----|
| 서버 | `PORT`, `NODE_ENV`, `SERVER_URL`, `FRONTEND_URLS`, `SESSION_SECRET`, `HTTP_KEEP_ALIVE_TIMEOUT_MS`, `LOGIN_PREFIX` |
| DB / 검색 | `DATABASE_URL`, `MEILISEARCH_HOST`, `MEILISEARCH_API_KEY` |
| 인증 (JWT) | `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES`, `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES` |
| 인증 (OAuth) | `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_APP_ID` |
| 푸시 알림 | `FIREBASE_SERVICE_ACCOUNT_KEY` 또는 `FIREBASE_SERVICE_ACCOUNT_PATH` |
| 외부 음악 API | `LASTFM_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `YOUTUBE_API_KEY` |
| Discord 웹훅 | `DISCORD_SIGNUP_WEBHOOK_URL`, `DISCORD_APP_STORE_REVIEW_WEBHOOK_URL` |
| 모니터링 | `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`, `SENTRY_TRACES_SAMPLE_RATE`, `TEMPO_ENDPOINT`, `TEMPO_TOKEN` |

## **📚 Docs**

- 부하 테스트(k6): [k6/README.md](k6/README.md)
- 외부 API 모니터링(Grafana): [monitoring/README.md](monitoring/README.md)
- API 문서: 서버 실행 후 `/api-docs` (Swagger)

## **💻 Coding Convention**

### 🧱 Code Rules
- 기능 모듈은 `Controller → Service → PrismaService` 구조를 따릅니다.
- 외부 HTTP 호출은 Nest `HttpService` + `firstValueFrom`으로만 합니다. bare `axios` / `fetch`는 린트 규칙으로 금지돼 있습니다 (외부 API 메트릭 수집 지점 단일화).
- 도메인 예외는 `BusinessException` + `ErrorCode`로 던집니다.
- 운영 DB는 `npx prisma migrate deploy`로만 변경합니다. raw SQL로 직접 수정하지 않습니다.

### 🔀 Git Flow
1. Issue 생성
2. Issue 기준으로 Branch 생성
3. 개발 진행
   → add → commit → push
4. Pull Request 생성
5. 팀원 Code Review 진행
6. Review 완료 후 Merge

### 🏷 Type & Emoji Convention
```
✨ feat: 새로운 기능 추가 (API, 비즈니스 로직, UI 기능)
🐛 fix: 버그 수정
📝 docs: 문서 추가 / 수정 / 삭제
♻️ refactor: 코드 리팩토링 (기능 변화 없음)
🎨 style: 코드 스타일 수정 (포맷, 세미콜론 등 / 로직 변경 없음)
🔧 chore: 빌드 설정, 패키지 매니저 등 기타 작업
🔥 remove: 파일 또는 코드 삭제
🚀 deploy: 운영 서버 배포 설정 변경
```

### 🌿 Branch Naming Convention
> 형식  
  `{type}/#{이슈번호}-기능설명`

  ```
  feat/#123-user-login-api
  ```

### 💬 Commit Message Convention
> 형식 
  `{깃모지} {type}: 기능설명`

  ```
  ✨ feat: 로그인 api 구현
  🐛 fix: 토큰 만료 오류 수정
  ```

### 📝 Issue Title Convention
> 형식  
  `{깃모지} {Type}: 기능설명`

  ```
  🎉 Init: Prisma 모델 정의
  🐛 Fix: 로그인 시 토큰 오류
  ```

### 🔃 Pull Request Title Convention
> 형식  
  `{깃모지} {Type}: #{이슈번호} 기능 설명`

  ```
  🎉 Init: #1 Prisma 모델 정의
  ✨ Feat: #5 OpenAPI 통해 공연 데이터 수집
  ```

## **🚀 Deploy**

### 브랜치 전략

| 브랜치 | 설명 | 서버 | API 버전 | 포트 |
|--------|------|------|----------|------|
| `main` | 운영 서버 배포 | prod EC2 (`/opt/app`, `app.service`) | v7 | 4000 |
| `develop` | 개발 서버 배포 | dev EC2 (`/opt/app`, `app.service`) | v7 | 3000 |
| `legacy` | 구버전 운영 유지 | prod EC2 (`/opt/app-legacy`, `app-legacy.service`) | v6 | 3000 |

> API 버전은 `src/common/constants/api-prefix.ts`의 `API_PREFIX`로 관리합니다.

### Nginx 라우팅 (prod)

```
/api/v6/  →  port 3000 (legacy)
/api/v7/  →  port 4000 (main)
/auth/    →  port 4000 (main)
```

> legacy 서버의 OAuth 콜백 경로는 `LOGIN_PREFIX` 환경 변수로 구분합니다.

### 배포 파이프라인

GitHub Actions(`.github/workflows/deploy-main.yml`)가 브랜치 push 시 실행됩니다.

1. 빌드 후 Sentry release 생성 및 source map 업로드
2. rsync로 대상 EC2에 업로드
3. `prisma/**` 변경이 있을 때만 `prisma migrate deploy` 실행
4. systemd 서비스 재시작
5. `GET /health`로 배포 후 헬스체크 (실패 시 워크플로우 실패)

### 버전 전환 패턴

```
새 버전(vN+1) 완성 시: main → legacy 머지, develop → main 머지
```



