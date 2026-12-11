import { Test, TestingModule } from '@nestjs/testing';
import { NotificationType } from '@prisma/client';
import { NotificationService } from '../service/notification.service';
import { PrismaService } from 'prisma/prisma.service';
import { NotificationSettingsService } from '../service/notification-settings.service';
import { FcmTokenService } from '../service/fcm-token.service';
import { NotificationHistoryService } from '../service/notification-history.service';
import { PushSenderService } from '../service/push-sender.service';
import { NotificationStrategyService } from '../strategies/notification-strategy.service';
import { EntryAlertService } from '../service/entry-alert.service';

const mockSendEachForMulticast = jest.fn();

jest.mock('../fcm/firebase-admin', () => ({
  getMessaging: jest.fn(() => ({
    sendEachForMulticast: mockSendEachForMulticast,
  })),
  admin: {},
}));

jest.mock('src/common/utils/date.util', () => ({
  isNightTimeKst: jest.fn(() => false),
}));

describe('Notification send integration (FCM mock)', () => {
  let service: NotificationService;

  const mockPrisma = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    notificationSet: { upsert: jest.fn(), findMany: jest.fn() },
    notificationConsent: { create: jest.fn(), createMany: jest.fn() },
    fcmToken: { findMany: jest.fn(), deleteMany: jest.fn() },
    notificationHistories: { createMany: jest.fn() },
    $transaction: jest.fn((cb: (tx: unknown) => Promise<unknown>) =>
      cb(mockPrisma),
    ),
  };

  const mockStrategyService = {
    getStrategy: jest.fn(),
    createTicketReminderStrategy: jest.fn(),
  };

  const mockSettingsService = {};
  const mockFcmTokenService = {};
  const mockHistoryService = {
    createNotificationHistories: jest.fn(),
  };
  const mockEntryAlertService = {
    getEntryAlertsAndMarkShown: jest.fn(),
  };

  beforeEach(async () => {
    mockSendEachForMulticast.mockResolvedValue({
      successCount: 1,
      responses: [{ success: true }],
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: NotificationSettingsService, useValue: mockSettingsService },
        { provide: FcmTokenService, useValue: mockFcmTokenService },
        { provide: NotificationHistoryService, useValue: mockHistoryService },
        PushSenderService,
        { provide: NotificationStrategyService, useValue: mockStrategyService },
        { provide: EntryAlertService, useValue: mockEntryAlertService },
        {
          provide: 'PROM_METRIC_FCM_NOTIFICATION_SENT_TOTAL',
          useValue: { inc: jest.fn() },
        },
        {
          provide: 'PROM_METRIC_FCM_NOTIFICATION_SUCCESS_TOTAL',
          useValue: { inc: jest.fn() },
        },
        {
          provide: 'PROM_METRIC_FCM_NOTIFICATION_FAILURE_TOTAL',
          useValue: { inc: jest.fn() },
        },
        {
          provide: 'PROM_METRIC_FCM_SEND_DURATION_SECONDS',
          useValue: { startTimer: jest.fn().mockReturnValue(() => {}) },
        },
        {
          provide: 'PROM_METRIC_FCM_BATCH_SIZE',
          useValue: { observe: jest.fn() },
        },
        {
          provide: 'PROM_METRIC_FCM_SKIP_TOTAL',
          useValue: { inc: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<NotificationService>(NotificationService);
    jest.clearAllMocks();
    mockSendEachForMulticast.mockResolvedValue({
      successCount: 1,
      responses: [{ success: true }],
    });
  });

  it('sendPushNotification 호출 시 FCM sendEachForMulticast에 기대한 payload로 호출됨', async () => {
    mockPrisma.notificationSet.findMany.mockResolvedValue([
      {
        userId: 1,
        ticketAlert: true,
        infoAlert: true,
        interestAlert: true,
        recommendAlert: false,
        nightAlert: false,
      },
    ]);
    mockPrisma.fcmToken.findMany.mockResolvedValue([
      { token: 'test-fcm-token-1', userId: 1 },
    ]);
    mockHistoryService.createNotificationHistories.mockResolvedValue(undefined);

    await service.sendPushNotification({
      type: NotificationType.PRE_TICKETING_10MIN,
      title: '선호 아티스트의 선예매 오픈🔥',
      content:
        "관심 콘서트로 선택하신 '테스트콘서트', 선예매 일정 소식이 도착했어요.",
      targetId: '100',
      userIds: [1],
    });

    expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
    const [message] = mockSendEachForMulticast.mock.calls[0];
    expect(message.notification?.title).toBe('선호 아티스트의 선예매 오픈🔥');
    expect(message.notification?.body).toContain('관심 콘서트');
    expect(message.data?.notificationType).toBe('PRE_TICKETING_10MIN');
    expect(message.data?.targetId).toBe('100');
    expect(message.tokens).toEqual(['test-fcm-token-1']);
  });

  it('발송 성공 시 historyService.createNotificationHistories 호출됨', async () => {
    mockPrisma.notificationSet.findMany.mockResolvedValue([
      {
        userId: 1,
        infoAlert: true,
        nightAlert: false,
        ticketAlert: true,
        interestAlert: true,
        recommendAlert: false,
      },
    ]);
    mockPrisma.fcmToken.findMany.mockResolvedValue([
      { token: 'token-a', userId: 1 },
    ]);
    mockHistoryService.createNotificationHistories.mockResolvedValue(undefined);

    await service.sendPushNotification({
      type: NotificationType.CONCERT_INFO_UPDATE_SETLIST,
      title: '셋리스트가 등록이 됐어요!',
      content:
        'OOO 콘서트 공연의 예상 셋리스트가 등록됐어요. 콘서트 가기 전까지 주요 노래를 익혀보아요!',
      targetId: '50',
      userIds: [1],
    });

    expect(mockHistoryService.createNotificationHistories).toHaveBeenCalledWith(
      [1],
      NotificationType.CONCERT_INFO_UPDATE_SETLIST,
      '셋리스트가 등록이 됐어요!',
      'OOO 콘서트 공연의 예상 셋리스트가 등록됐어요. 콘서트 가기 전까지 주요 노래를 익혀보아요!',
      '50',
      null,
    );
  });

  it('FCM 실패 토큰 있으면 fcmToken.deleteMany 호출됨', async () => {
    mockPrisma.notificationSet.findMany.mockResolvedValue([
      {
        userId: 1,
        infoAlert: true,
        nightAlert: false,
        ticketAlert: true,
        interestAlert: true,
        recommendAlert: false,
      },
    ]);
    mockPrisma.fcmToken.findMany.mockResolvedValue([
      { token: 'invalid-token', userId: 1 },
    ]);
    mockPrisma.fcmToken.deleteMany.mockResolvedValue({ count: 1 });
    mockSendEachForMulticast.mockResolvedValue({
      successCount: 0,
      responses: [
        {
          success: false,
          error: { code: 'messaging/invalid-registration-token' },
        },
      ],
    });

    const result = await service.sendPushNotification({
      type: NotificationType.CONCERT_INFO_UPDATE_SETLIST,
      title: '제목',
      content: '내용',
      userIds: [1],
    });

    expect(result.sent).toBe(0);
    expect(result.failed).toBe(1);
    expect(mockPrisma.fcmToken.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ['invalid-token'] } },
    });
  });

  describe('onBeforeSend (발송 경계)', () => {
    const params = {
      type: NotificationType.PRE_TICKETING_10MIN,
      title: 't',
      content: 'c',
      userIds: [1],
      skipUserFilter: true,
    };

    it('FCM 호출 직전에 호출된다', async () => {
      mockPrisma.fcmToken.findMany.mockResolvedValue([
        { token: 'tok', userId: 1 },
      ]);
      mockHistoryService.createNotificationHistories.mockResolvedValue(
        undefined,
      );
      const order: string[] = [];
      mockSendEachForMulticast.mockImplementationOnce(async () => {
        order.push('fcm');
        return { successCount: 1, responses: [{ success: true }] };
      });

      await service.sendPushNotification({
        ...params,
        onBeforeSend: () => order.push('before'),
      });

      expect(order).toEqual(['before', 'fcm']);
    });

    it('토큰 조회에서 실패하면 호출되지 않는다', async () => {
      mockPrisma.fcmToken.findMany.mockRejectedValueOnce(new Error('DB 장애'));
      const onBeforeSend = jest.fn();

      await expect(
        service.sendPushNotification({ ...params, onBeforeSend }),
      ).rejects.toThrow('DB 장애');
      expect(onBeforeSend).not.toHaveBeenCalled();
    });

    it('보낼 토큰이 없으면 호출되지 않는다', async () => {
      mockPrisma.fcmToken.findMany.mockResolvedValue([]);
      const onBeforeSend = jest.fn();

      await service.sendPushNotification({ ...params, onBeforeSend });

      expect(onBeforeSend).not.toHaveBeenCalled();
    });
  });
});
