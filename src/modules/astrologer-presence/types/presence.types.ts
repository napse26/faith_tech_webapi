import { PresenceStatus, ConnectionStatus } from '@prisma/client';

export type EffectivePresenceStatus = PresenceStatus;
export type DeviceConnectionStatus = ConnectionStatus;
export type ActiveConsultationType = 'CHAT' | 'CALL' | 'VOICE' | 'VIDEO' | 'OTHER' | null;

export interface PresenceCalculationInput {
  hasActiveDevice: boolean;
  isAvailable: boolean;
  isOnBreak: boolean;
  breakExpiresAt?: Date | null;
  activeConsultationId?: string | null;
  activeConsultationType?: string | null;
  now?: Date;
}

export interface CalculatedPresence {
  status: PresenceStatus;
  connectionStatus: ConnectionStatus;
  isAvailable: boolean;
  canAcceptChat: boolean;
  canAcceptCall: boolean;
  isOnBreak: boolean;
  isBusy: boolean;
  isOnline: boolean;
}

export interface RedisPresenceRecord {
  astrologerId: string;
  status: PresenceStatus;
  connectionStatus: ConnectionStatus;
  isAvailable: boolean;
  isOnBreak: boolean;
  breakReason: string | null;
  breakExpiresAt: string | null;
  currentConsultationId: string | null;
  currentConsultationType: string | null;
  lastHeartbeatAt: string | null;
  lastOnlineAt: string | null;
  lastOfflineAt: string | null;
  activeDeviceCount: number;
  updatedAt: string;
}

export interface PublicAstrologerPresence {
  astrologerId: number;
  status: PresenceStatus;
  isAvailable: boolean;
  canAcceptChat: boolean;
  canAcceptCall: boolean;
  lastSeenAt: string | null;
}

export interface OwnAstrologerPresence {
  astrologerId: number;
  status: PresenceStatus;
  connectionStatus: ConnectionStatus;
  isAvailable: boolean;
  isOnBreak: boolean;
  breakReason: string | null;
  breakStartedAt: string | null;
  breakExpiresAt: string | null;
  canAcceptChat: boolean;
  canAcceptCall: boolean;
  lastHeartbeatAt: string | null;
  lastOnlineAt: string | null;
  lastOfflineAt: string | null;
  currentConsultation: {
    consultationId: string;
    consultationType: string;
  } | null;
  connectedDeviceCount: number;
}

export interface PresenceBroadcastPayload {
  astrologerId: number;
  status: PresenceStatus;
  previousStatus?: PresenceStatus | null;
  isAvailable: boolean;
  canAcceptChat: boolean;
  canAcceptCall: boolean;
  lastSeenAt: string | null;
  timestamp: string;
}

export interface OnlineAstrologersFilter {
  page?: number;
  limit?: number;
  sortBy?: 'rating' | 'experience' | 'price_asc' | 'price_desc' | 'default';
  minRating?: number;
  specializationId?: number;
  languageId?: number;
  consultationType?: 'CHAT' | 'CALL' | 'VIDEO';
  search?: string;
}

export interface AdminPresenceFilter {
  status?: PresenceStatus;
  search?: string;
  page?: number;
  limit?: number;
}
