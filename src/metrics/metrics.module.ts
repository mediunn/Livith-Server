import { Module, OnModuleDestroy, Provider } from '@nestjs/common';
import {
  makeCounterProvider,
  makeGaugeProvider,
  makeHistogramProvider,
  PrometheusModule,
} from '@willsoto/nestjs-prometheus';
import { HttpMetricsInterceptor } from './http-metrics.interceptor';
import { SchedulerMetricsService } from './scheduler-metrics.service';
import { ExternalApiMetricsService } from './external-api-metrics.service';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const elHistogram = monitorEventLoopDelay({ resolution: 20 });
elHistogram.enable();

const httpMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'http_request_total',
    help: '총 HTTP 요청 수',
    labelNames: ['method', 'route', 'status_class'],
  }),
  makeHistogramProvider({
    name: 'http_request_duration_seconds',
    help: '요청 처리 시간 (초)',
    labelNames: ['method', 'route'],
    buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2, 5],
  }),
  makeGaugeProvider({
    name: 'http_requests_in_flight',
    help: '현재 처리 중인 요청 수',
    labelNames: ['method', 'route'],
  }),
];

const dbMetricProviders: Provider[] = [
  makeHistogramProvider({
    name: 'db_query_duration_seconds',
    help: '쿼리 실행 시간 (초)',
    labelNames: ['operation'],
    buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5],
  }),
  makeCounterProvider({
    name: 'db_query_total',
    help: '총 쿼리 수',
    labelNames: ['operation', 'model', 'success'],
  }),
  makeCounterProvider({
    name: 'db_slow_query_total',
    help: '슬로우 쿼리 수 (1초 이상)',
    labelNames: ['operation', 'model'],
  }),
];

const fcmMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'fcm_notification_sent_total',
    help: '발송된 알림 수',
    labelNames: ['notification_type'],
  }),
  makeCounterProvider({
    name: 'fcm_notification_success_total',
    help: '발송 성공 수',
    labelNames: ['notification_type'],
  }),
  makeCounterProvider({
    name: 'fcm_notification_failure_total',
    help: '발송 실패 수',
    labelNames: ['notification_type'],
  }),
  makeCounterProvider({
    name: 'fcm_skip_total',
    help: 'FCM 발송이 시도 전에 slient drop 된 횟수',
    labelNames: ['reason'],
  }),
  makeHistogramProvider({
    name: 'fcm_send_duration_seconds',
    help: 'FCM 발송 소요 시간',
    labelNames: ['notification_type'],
    buckets: [0.1, 0.5, 1, 2, 5, 10, 30],
  }),
  makeHistogramProvider({
    name: 'fcm_batch_size',
    help: '배치당 발송 수',
    labelNames: ['notification_type'],
    buckets: [1, 10, 50, 100, 200, 500],
  }),
];

const schedulerMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'scheduler_job_execution_total',
    help: '스케줄러 실행 횟수',
    labelNames: ['job_name'],
  }),
  makeHistogramProvider({
    name: 'scheduler_job_duration_seconds',
    help: '스케줄러 실행 시간',
    labelNames: ['job_name'],
    buckets: [0.1, 0.5, 1, 5, 10, 30, 60, 120],
  }),
  makeCounterProvider({
    name: 'scheduler_job_success_total',
    help: '스케줄러 성공 횟수',
    labelNames: ['job_name'],
  }),
  makeCounterProvider({
    name: 'scheduler_job_failure_total',
    help: '스케줄러 실패 횟수',
    labelNames: ['job_name'],
  }),
  makeCounterProvider({
    name: 'scheduler_job_items_processed',
    help: '처리된 항목 수',
    labelNames: ['job_name'],
  }),
  makeGaugeProvider({
    name: 'scheduler_job_last_success_timestamp',
    help: '마지막 성공 시간',
    labelNames: ['job_name'],
  }),
];

const externalApiMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'external_api_request_total',
    help: '외부 API 호출 수',
    labelNames: ['api', 'method', 'status_class'],
  }),
  makeHistogramProvider({
    name: 'external_api_request_duration_seconds',
    help: '외부 API 응답 시간 (초)',
    labelNames: ['api', 'method'],
    buckets: [0.05, 0.1, 0.3, 0.5, 1, 2, 5, 10],
  }),
  makeGaugeProvider({
    name: 'external_api_requests_in_flight',
    help: '진행 중인 외부 API 호출 수',
    labelNames: ['api'],
  }),
];

const recommendationMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'recommendation_cache_total',
    help: 'SWR 캐시 결과',
    labelNames: ['cache', 'result'],
  }),
  makeCounterProvider({
    name: 'recommendation_coalesced_total',
    help: 'Coalescing으로 합쳐진(dedup된) 중복 요청 수',
    labelNames: ['api'],
  }),
  makeCounterProvider({
    name: 'lastfm_rate_limit_total',
    help: 'LastFM error 29 발생 수',
  }),
  makeCounterProvider({
    name: 'lastfm_retry_total',
    help: 'Bottleneck 재시도 횟수',
  }),
  makeCounterProvider({
    name: 'youtube_quota_exceeded_total',
    help: 'YouTube quota 초과 수',
  }),
  makeCounterProvider({
    name: 'spotify_error_total',
    help: 'Spotify 토큰 실패/404',
    labelNames: ['kind'], // token_failure | not_found
  }),
];

const authMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'auth_failure_total',
    help: '인증 단계에서 거절된 횟수',
    labelNames: ['provider', 'reason'],
  }),
];

const processMetricProviders: Provider[] = [
  makeGaugeProvider({
    name: 'app_process_resident_memory_bytes',
    help: 'V8 + 네이티브 RSS (OS가 본 프로세스 메모리)',
    collect() {
      this.set(process.memoryUsage().rss);
    },
  }),
  makeGaugeProvider({
    name: 'app_process_heap_used_bytes',
    help: 'V8 heap used (실제 사용 중인 JS 객체 메모리)',
    collect() {
      this.set(process.memoryUsage().heapUsed);
    },
  }),
  makeGaugeProvider({
    name: 'app_eventloop_lag_p99_seconds',
    help: 'Event loop p99 lag (지난 scrape 이후 누적 분포의 p99)',
    collect() {
      this.set(elHistogram.percentile(99) / 1e9);
      elHistogram.reset();
    },
  }),
];

const searchMetricProviders: Provider[] = [
  makeHistogramProvider({
    name: 'meilisearch_search_duration_seconds',
    help: 'Meilisearch search() 호출 지연',
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2],
  }),
  makeCounterProvider({
    name: 'search_result_total',
    help: '검색 호출 + 결과 유무 분포',
    labelNames: ['has_result'], // 'yes' | 'no'
  }),
  makeCounterProvider({
    name: 'meilisearch_reindex_failure_total',
    help: 'bulkUpsertAll 실패',
    labelNames: ['reason'], // 'timeout' | 'http_error' | 'unknown'
  }),
];

const notificationQueueMetricProviders: Provider[] = [
  makeCounterProvider({
    name: 'notification_queue_outcome_total',
    help: '알림 큐 행 처리 결과',
    labelNames: ['result', 'event_type'], // sent | unhandled | retry | dead | partial | stale
  }),
  makeGaugeProvider({
    name: 'notification_queue_pending',
    help: '처리 대기 중인 알림 큐 행 수 (재시도 대기 포함)',
  }),
  makeGaugeProvider({
    name: 'notification_queue_oldest_pending_seconds',
    help: '가장 오래 대기 중인 알림 큐 행의 대기 시간 (초)',
  }),
];

const allMetricProviders: Provider[] = [
  ...httpMetricProviders,
  ...dbMetricProviders,
  ...fcmMetricProviders,
  ...schedulerMetricProviders,
  ...externalApiMetricProviders,
  ...recommendationMetricProviders,
  ...authMetricProviders,
  ...processMetricProviders,
  ...searchMetricProviders,
  ...notificationQueueMetricProviders,
];

@Module({
  imports: [
    PrometheusModule.register({
      path: '/metrics', // 매트릭 엔드포인트
      defaultMetrics: {
        enabled: false, // Node.js 기본 메트릭 비활성화
      },
    }),
  ],
  providers: [
    HttpMetricsInterceptor,
    SchedulerMetricsService,
    ExternalApiMetricsService,
    ...allMetricProviders,
  ],
  exports: [
    PrometheusModule,
    HttpMetricsInterceptor,
    SchedulerMetricsService,
    ExternalApiMetricsService,
    ...allMetricProviders,
  ],
})
export class MetricsModule implements OnModuleDestroy {
  onModuleDestroy() {
    elHistogram.disable();
  }
}
