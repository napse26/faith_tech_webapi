jest.mock('../../src/config/database', () => ({
  prisma: {
    user_devices: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
    },
  },
}));

const sendEachForMulticastMock = jest.fn();

jest.mock('firebase-admin', () => ({
  __esModule: true,
  default: {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: jest.fn(),
    credential: { cert: jest.fn() },
    messaging: () => ({
      sendEachForMulticast: sendEachForMulticastMock,
    }),
  },
}));

import { prisma } from '../../src/config/database';
import { pushNotificationService } from '../../src/modules/notifications/push-notification.service';

const mockPrisma = prisma as unknown as {
  user_devices: Record<string, jest.Mock>;
};

describe('PushNotificationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registers a new FCM token into user_devices', async () => {
    mockPrisma.user_devices.findFirst.mockResolvedValue(null);
    mockPrisma.user_devices.create.mockResolvedValue({ device_id: BigInt(1) });

    await pushNotificationService.registerDeviceToken(BigInt(42), {
      token: 'fcm_token_sample_123456',
      deviceType: 'ANDROID',
    });

    expect(mockPrisma.user_devices.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          user_id: BigInt(42),
          device_token: 'fcm_token_sample_123456',
          is_active: true,
        }),
      })
    );
  });

  it('sends multicast FCM push and deactivates invalid tokens', async () => {
    mockPrisma.user_devices.findMany.mockResolvedValue([
      { device_id: BigInt(1), device_token: 'valid_fcm_token_123456' },
      { device_id: BigInt(2), device_token: 'dead_fcm_token_123456' },
    ]);
    sendEachForMulticastMock.mockResolvedValue({
      successCount: 1,
      failureCount: 1,
      responses: [
        { success: true },
        { success: false, error: { code: 'messaging/registration-token-not-registered' } },
      ],
    });
    mockPrisma.user_devices.updateMany.mockResolvedValue({ count: 1 });

    const res = await pushNotificationService.sendToUser(BigInt(42), {
      title: 'Incoming Consultation',
      body: 'Devotee is calling',
      priority: 'high',
      channelId: 'incoming_consultations',
    });

    expect(res).toEqual({ sent: 1, failed: 1 });
    expect(mockPrisma.user_devices.updateMany).toHaveBeenCalledWith({
      where: { device_token: { in: ['dead_fcm_token_123456'] } },
      data: { is_active: false },
    });
  });
});
