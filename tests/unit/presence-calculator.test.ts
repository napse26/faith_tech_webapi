import { presenceCalculatorService } from '../../src/modules/astrologer-presence/services/presence-calculator.service';

describe('PresenceCalculatorService (Unit)', () => {
  const now = new Date('2026-12-02T10:00:00.000Z');

  it('Priority 1: returns OFFLINE when no active device is connected even if available or on break', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: false,
      isAvailable: true,
      isOnBreak: true,
      activeConsultationId: 'consult-1',
      activeConsultationType: 'CHAT',
      now
    });

    expect(result.status).toBe('OFFLINE');
    expect(result.connectionStatus).toBe('DISCONNECTED');
    expect(result.isAvailable).toBe(false);
    expect(result.canAcceptChat).toBe(false);
    expect(result.canAcceptCall).toBe(false);
    expect(result.isOnline).toBe(false);
  });

  it('Priority 2: returns ON_BREAK when connected and an unexpired break is active', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: true,
      breakExpiresAt: new Date(now.getTime() + 15 * 60 * 1000),
      now
    });

    expect(result.status).toBe('ON_BREAK');
    expect(result.connectionStatus).toBe('CONNECTED');
    expect(result.isOnBreak).toBe(true);
    expect(result.isAvailable).toBe(false);
    expect(result.canAcceptChat).toBe(false);
    expect(result.canAcceptCall).toBe(false);
  });

  it('automatically ignores expired break and returns ONLINE when connected and available', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: true,
      breakExpiresAt: new Date(now.getTime() - 1000),
      now
    });

    expect(result.status).toBe('ONLINE');
    expect(result.isOnBreak).toBe(false);
    expect(result.canAcceptChat).toBe(true);
    expect(result.canAcceptCall).toBe(true);
  });

  it('Priority 3: returns ON_CHAT when connected with an active CHAT consultation', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: false,
      activeConsultationId: 'chat-uuid-123',
      activeConsultationType: 'CHAT',
      now
    });

    expect(result.status).toBe('ON_CHAT');
    expect(result.isBusy).toBe(true);
    expect(result.canAcceptChat).toBe(false);
    expect(result.canAcceptCall).toBe(false);
  });

  it('Priority 4: returns ON_CALL when connected with an active CALL or VOICE consultation', () => {
    const callRes = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: false,
      activeConsultationId: 'call-123',
      activeConsultationType: 'CALL',
      now
    });
    const voiceRes = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: false,
      activeConsultationId: 'voice-456',
      activeConsultationType: 'VOICE',
      now
    });

    expect(callRes.status).toBe('ON_CALL');
    expect(voiceRes.status).toBe('ON_CALL');
    expect(callRes.isBusy).toBe(true);
    expect(callRes.canAcceptCall).toBe(false);
  });

  it('Priority 5: returns BUSY for other active consultation types (e.g., VIDEO)', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: false,
      activeConsultationId: 'video-789',
      activeConsultationType: 'VIDEO',
      now
    });

    expect(result.status).toBe('BUSY');
    expect(result.isBusy).toBe(true);
    expect(result.canAcceptChat).toBe(false);
    expect(result.canAcceptCall).toBe(false);
  });

  it('Priority 6: returns ONLINE when connected, available, not on break, and no active consultation', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: true,
      isOnBreak: false,
      now
    });

    expect(result.status).toBe('ONLINE');
    expect(result.isAvailable).toBe(true);
    expect(result.canAcceptChat).toBe(true);
    expect(result.canAcceptCall).toBe(true);
    expect(result.isBusy).toBe(false);
  });

  it('Priority 7: returns AWAY when connected but availability is disabled', () => {
    const result = presenceCalculatorService.calculate({
      hasActiveDevice: true,
      isAvailable: false,
      isOnBreak: false,
      now
    });

    expect(result.status).toBe('AWAY');
    expect(result.connectionStatus).toBe('CONNECTED');
    expect(result.isOnline).toBe(true);
    expect(result.isAvailable).toBe(false);
    expect(result.canAcceptChat).toBe(false);
    expect(result.canAcceptCall).toBe(false);
  });
});
