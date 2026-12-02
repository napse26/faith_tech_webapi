# PROMPT 1: PRODUCTION-READY REAL-TIME ASTROLOGER PRESENCE MANAGEMENT SYSTEM

## 1. PROJECT BACKGROUND

I am developing an Astrology Consultation Platform similar to Astrotalk.

My existing backend project is:

Project Name: faith_tech_webapi

Existing Technology Stack:
- Node.js
- TypeScript
- Express.js
- PostgreSQL
- Prisma ORM
- JWT Authentication
- AWS Ubuntu EC2
- PM2
- Nginx

Existing backend modules include:
- Authentication
- Users
- Astrologers
- Availability
- Consultations
- Chat
- Wallet
- Payments
- Reviews
- Notifications

Frontend applications:
1. Astrologer Application: Google AI Studio
2. Customer Application: Google Antigravity

Both applications communicate with the same Node.js backend.

## 2. MAIN OBJECTIVE

Develop a complete production-ready Real-Time Astrologer Presence and Availability Management System.

The system should work similarly to Astrotalk.

Customers should immediately see whether an astrologer is:

- ONLINE
- OFFLINE
- BUSY
- ON_CHAT
- ON_CALL
- ON_BREAK
- AWAY

Status changes must be reflected in the customer application without refreshing the page.

Use:
- Socket.IO for real-time communication.
- Redis for temporary presence storage.
- PostgreSQL for permanent status records and history.
- Prisma ORM for database operations.
- Background workers for heartbeat expiration and reconciliation.

Do not create a separate backend application. Integrate everything into the existing backend architecture.

# 3. IMPORTANT DATABASE SAFETY REQUIREMENTS

Before making any changes:

1. Inspect the complete existing project.
2. Read package.json.
3. Read prisma/schema.prisma.
4. Inspect existing database models and relations.
5. Inspect existing authentication middleware.
6. Inspect astrologer APIs.
7. Inspect consultation and booking APIs.
8. Inspect existing chat and call functionality.
9. Inspect existing error handling and API response structure.
10. Inspect existing environment configuration.

CRITICAL:

- Never delete existing database tables.
- Never delete existing columns.
- Never delete existing records.
- Never reset PostgreSQL.
- Never run prisma migrate reset.
- Never replace the existing Prisma schema.
- Never remove existing API functionality.
- Never modify wallet business logic unnecessarily.
- Never break existing consultation APIs.

Make only additive and backward-compatible changes.

Before executing any migration:
- Explain the migration changes.
- Generate a database backup recommendation.
- Use a safe Prisma migration.
- Review migration SQL for destructive operations.
- Preserve existing production data.

Do not execute destructive commands such as DROP TABLE, TRUNCATE or destructive db push operations.

# 4. ASTROLOGER PRESENCE STATUS DESIGN

Implement two separate concepts:

A. Connection State:
- CONNECTED
- DISCONNECTED

B. Availability and Consultation State:
- ONLINE
- OFFLINE
- BUSY
- ON_CHAT
- ON_CALL
- ON_BREAK
- AWAY

The backend must calculate the effective customer-facing status.

Business rules:

ONLINE:
Astrologer is connected, has enabled availability and has no active consultation.

OFFLINE:
Astrologer has no valid active device session or has explicitly logged out.

BUSY:
Astrologer has an active consultation or is otherwise unavailable due to an active booking.

ON_CHAT:
Astrologer is participating in an active chat consultation.

ON_CALL:
Astrologer is participating in an active voice consultation.

ON_BREAK:
Astrologer has manually enabled break mode.

AWAY:
Astrologer is connected but has temporarily marked themselves unavailable.

Status priority:

1. OFFLINE if no valid connection exists.
2. ON_BREAK if an active break exists.
3. ON_CHAT if an active chat consultation exists.
4. ON_CALL if an active call consultation exists.
5. BUSY if another active consultation exists.
6. ONLINE if availability is enabled.
7. AWAY if connected but not accepting consultations.

Define and document how status priority is implemented so that contradictory statuses cannot occur.

Do not allow frontend applications to directly assign BUSY, ON_CHAT or ON_CALL.

These statuses must be controlled by backend consultation lifecycle events.

# 5. DATABASE DESIGN - PRISMA

Inspect the existing Prisma schema and add the following models only if equivalent functionality does not already exist.

## Model: AstrologerPresence

Fields:

- id: UUID
- astrologerId: UUID, unique
- status: PresenceStatus
- connectionStatus: ConnectionStatus
- isAvailable: Boolean
- lastHeartbeatAt: DateTime?
- lastOnlineAt: DateTime?
- lastOfflineAt: DateTime?
- currentConsultationId: UUID?
- createdAt: DateTime
- updatedAt: DateTime

Add appropriate relations to the existing astrologer model.

## Model: AstrologerDeviceSession

Fields:

- id: UUID
- astrologerId: UUID
- deviceId: String
- socketSessionId: String?
- isConnected: Boolean
- lastHeartbeatAt: DateTime?
- connectedAt: DateTime
- disconnectedAt: DateTime?
- createdAt: DateTime
- updatedAt: DateTime

Support multiple devices per astrologer.

One disconnected device must not mark an astrologer offline if another valid device remains connected.

## Model: AstrologerPresenceLog

Fields:

- id: UUID
- astrologerId: UUID
- previousStatus: PresenceStatus?
- newStatus: PresenceStatus
- changedBy: String
- reason: String?
- metadata: Json?
- createdAt: DateTime

Maintain a permanent audit history of status changes.

Use indexes for:
- astrologerId
- status
- createdAt
- lastHeartbeatAt

Use correct foreign keys and referential integrity.

Adapt field types and relations to the actual existing schema.

# 6. REDIS IMPLEMENTATION

Integrate Redis into the existing backend.

Use a production-ready Redis client, preferably the existing project convention or ioredis.

Redis should manage temporary presence information.

Example key structure:

astrologer:presence:{astrologerId}

astrologer:devices:{astrologerId}

astrologer:session:{sessionId}

Recommended configuration:

HEARTBEAT_INTERVAL=15000

PRESENCE_TTL=45000

PRESENCE_RECONCILIATION_INTERVAL=30000

Store:
- Astrologer ID
- Connection state
- Availability preference
- Device IDs
- Last heartbeat timestamp
- Active session information

Use atomic Redis operations where required.

Use TTL to detect expired sessions.

Important:
- Do not store every heartbeat in PostgreSQL.
- Do not depend solely on Redis for permanent records.
- PostgreSQL must retain the latest durable status and history.
- Redis must provide fast live presence information.
- Reconciliation must repair inconsistencies between Redis and PostgreSQL.

If Redis becomes unavailable:
- Do not crash the entire Node.js application.
- Log the failure.
- Do not falsely report disconnected astrologers as online.
- Use a controlled degraded mode.
- Recover and reconcile presence when Redis becomes available again.

# 7. SOCKET.IO IMPLEMENTATION

Integrate Socket.IO with the existing Express HTTP server.

Do not create a separate HTTP server that conflicts with the existing application.

Use JWT authentication for Socket.IO connections.

Connection example:

Client connects using:

const socket = io(API_BASE_URL, {
  auth: {
    token: accessToken,
    deviceId: deviceId
  },
  transports: ["websocket", "polling"]
});

Validate:
- JWT signature.
- JWT expiration.
- User identity.
- User role.
- Astrologer account status.
- Device session authorization.

Create these Socket.IO rooms:

astrologer:{astrologerId}

customer:{customerId}

admin:presence

Customers must be able to subscribe to permitted astrologer presence updates.

Do not expose private consultation messages through public presence rooms.

## Socket.IO Events

### Client to Server

astrologer:availability:changed

Payload:

{
  "isAvailable": true
}

astrologer:heartbeat

Payload:

{
  "deviceId": "DEVICE_UUID"
}

astrologer:break:start

Payload:

{
  "reason": "Personal break"
}

astrologer:break:end

Payload:

{
  "deviceId": "DEVICE_UUID"
}

customer:presence:subscribe

Payload:

{
  "astrologerIds": ["UUID1", "UUID2"]
}

customer:presence:unsubscribe

Payload:

{
  "astrologerIds": ["UUID1"]
}

### Server to Client

astrologer:presence:updated

astrologer:availability:updated

astrologer:consultation:started

astrologer:consultation:ended

astrologer:presence:snapshot

astrologer:presence:reconnected

All server events must include a consistent event payload and timestamp.

Do not trust client-provided status values.

The server must calculate the final status.

# 8. REST API DEVELOPMENT

Implement the following APIs.

All endpoints must use existing authentication, authorization, validation and standardized response conventions.

## A. ASTROLOGER APIs

### 1. Go Online

POST /api/v1/astrologer/presence/online

Functionality:
- Validate astrologer JWT.
- Verify account is active.
- Verify there is no active consultation.
- Register device session.
- Set availability to enabled.
- Register heartbeat.
- Calculate effective presence.
- Broadcast updated status.

### 2. Go Offline

POST /api/v1/astrologer/presence/offline

Functionality:
- Disconnect the current device session.
- Recalculate availability based on other active sessions.
- Do not force OFFLINE if another valid device is connected.
- Broadcast status changes.

### 3. Heartbeat

POST /api/v1/astrologer/presence/heartbeat

Payload:

{
  "deviceId": "DEVICE_UUID"
}

Functionality:
- Verify the device session belongs to the authenticated astrologer.
- Refresh Redis TTL.
- Update last heartbeat in Redis.
- Update PostgreSQL only when required.
- Reject invalid or expired device sessions.

### 4. Update Availability

PUT /api/v1/astrologer/presence/availability

Payload:

{
  "isAvailable": true
}

Functionality:
- Allow astrologer to enable or disable consultation availability.
- Prevent availability from overriding an active consultation.
- Recalculate effective status.

### 5. Start Break

PUT /api/v1/astrologer/presence/break

Payload:

{
  "reason": "Personal break",
  "durationMinutes": 30
}

Functionality:
- Mark astrologer ON_BREAK.
- Optionally schedule automatic break expiration.
- Prevent new bookings during the break.
- Do not interrupt an already active consultation.

### 6. Resume After Break

PUT /api/v1/astrologer/presence/resume

Functionality:
- End active break.
- Recalculate presence.
- Return ONLINE only if connected, available and not busy.

### 7. Get Own Presence

GET /api/v1/astrologer/presence/me

Return:
- Current status.
- Connection state.
- Availability preference.
- Last heartbeat.
- Active consultation information where authorized.
- Connected device count.

## B. CUSTOMER APIs

### 1. List Astrologers

GET /api/v1/astrologers

Include:
- Astrologer profile.
- Rating.
- Experience.
- Chat price.
- Call price.
- Current effective status.
- isAvailable.
- canAcceptChat.
- canAcceptCall.

Do not expose internal Redis or device-session information.

### 2. Online Astrologers

GET /api/v1/astrologers/online

Support:
- Pagination.
- Sorting.
- Rating filters.
- Specialization filters.
- Language filters.
- Consultation type filters.

### 3. Get Single Astrologer Presence

GET /api/v1/astrologers/:id/presence

Return:

{
  "success": true,
  "data": {
    "astrologerId": "UUID",
    "status": "ONLINE",
    "isAvailable": true,
    "canAcceptChat": true,
    "canAcceptCall": true,
    "lastSeenAt": null
  }
}

### 4. Bulk Presence

GET /api/v1/astrologers/presence/bulk

Accept a list of astrologer IDs and return their effective statuses efficiently.

Avoid N+1 database queries.

## C. ADMIN APIs

GET /api/v1/admin/astrologers/presence

GET /api/v1/admin/astrologers/presence/analytics

GET /api/v1/admin/astrologers/:id/presence/history

PUT /api/v1/admin/astrologers/:id/presence/availability

Admin functions:
- View all live astrologer statuses.
- Filter by ONLINE, OFFLINE, BUSY and ON_BREAK.
- View last active time.
- View active consultation count.
- View daily online duration.
- View presence history.
- Enable or disable availability.
- Apply authorized administrative overrides.

Every override must have an audit record and a reason.

Admin overrides must never make an astrologer bookable during an active consultation.

# 9. CONSULTATION MODULE INTEGRATION

This is a critical requirement.

Integrate presence management with the existing consultation lifecycle.

When:
- Booking is accepted: validate astrologer availability.
- Consultation starts: mark astrologer busy.
- Chat starts: set ON_CHAT.
- Voice call starts: set ON_CALL.
- Consultation ends: recalculate status.
- Consultation is cancelled before starting: restore valid availability.
- Consultation fails: recalculate status.
- Refund occurs: preserve existing wallet refund logic.

IMPORTANT BUSINESS RULE:

An astrologer cannot accept two simultaneous consultations if the configured concurrency limit is one.

Implement booking protection through PostgreSQL transactions and row-level locking or equivalent safe conditional database operations.

Do not use Redis status alone to authorize a booking.

Presence is informational; booking acceptance must be validated atomically against the database.

Use consultationId as the authoritative reference for active consultation state.

# 10. AUTOMATIC OFFLINE DETECTION

Implement a background worker.

Expected workflow:

1. Astrologer sends heartbeat every 15 seconds.
2. Redis presence TTL is refreshed to 45 seconds.
3. If heartbeats stop, Redis session expires.
4. Background worker detects expired sessions.
5. Worker marks the affected device session disconnected.
6. Worker checks whether other active device sessions exist.
7. If none exist, calculate OFFLINE status.
8. Update PostgreSQL.
9. Create presence history record.
10. Broadcast status update to subscribed customers.

Use idempotent processing.

Avoid duplicate status history entries and duplicate notifications.

The background worker must recover correctly after application restarts.

# 11. SECURITY

Implement:

- JWT authentication.
- Role-based access control.
- Request validation.
- Socket.IO authentication.
- Device session ownership checks.
- Rate limiting.
- Redis authentication.
- Secure Redis network access.
- CORS allowlist for both frontend applications.
- Audit logging.
- Protection against forged presence events.
- Protection against unauthorized room subscriptions.

Never expose:
- JWT tokens.
- Redis keys.
- Internal device IDs.
- Private consultation details.
- Other astrologers' session information.

Do not use astrologerId supplied in request body as the identity source. Derive identity from authenticated JWT context.

# 12. PERFORMANCE AND SCALABILITY

The implementation must support:

- Multiple astrologers online simultaneously.
- Thousands of customer connections.
- Multiple Node.js application instances.
- Multiple devices per astrologer.
- Frequent status changes.
- Automatic reconnect.
- Large astrologer listings.
- Efficient bulk status retrieval.

Use Socket.IO Redis adapter for multi-instance broadcasting.

Use Redis pipelining or batching where appropriate.

Do not write every heartbeat to PostgreSQL.

Add appropriate database indexes.

Avoid N+1 queries.

Do not broadcast duplicate status events when effective status has not changed.

# 13. ENVIRONMENT VARIABLES

Add documentation for these variables.

PORT=
DATABASE_URL=
JWT_ACCESS_SECRET=
REDIS_URL=
REDIS_PASSWORD=
HEARTBEAT_INTERVAL=15000
PRESENCE_TTL=45000
PRESENCE_RECONCILIATION_INTERVAL=30000
FRONTEND_ASTROLOGER_URL=
FRONTEND_CUSTOMER_URL=

Use the project's existing environment validation system.

Do not hardcode credentials.

Do not commit secrets to Git.

Ensure production Redis connections use appropriate TLS and authentication when required by the hosting configuration.

# 14. PROJECT CODE STRUCTURE

Follow the existing project architecture.

If there is no equivalent structure, use a modular design similar to:

src/
  modules/
    astrologer-presence/
      controllers/
        astrologer-presence.controller.ts
        customer-presence.controller.ts
        admin-presence.controller.ts
      services/
        presence.service.ts
        presence-calculator.service.ts
        heartbeat.service.ts
        redis-presence.service.ts
      repositories/
        presence.repository.ts
      routes/
        astrologer-presence.routes.ts
        customer-presence.routes.ts
        admin-presence.routes.ts
      sockets/
        presence.gateway.ts
        presence.events.ts
      workers/
        presence-expiration.worker.ts
        presence-reconciliation.worker.ts
      validators/
        presence.validator.ts
      types/
        presence.types.ts
      constants/
        presence.constants.ts

Reuse existing utilities, middleware, services and response structures wherever possible.

# 15. TESTING

Create unit, integration and concurrency tests.

Test these scenarios:

1. Astrologer logs in and goes online.
2. Astrologer manually goes offline.
3. Heartbeat refreshes Redis TTL.
4. App closes unexpectedly.
5. Internet disconnects.
6. Internet reconnects.
7. Multiple devices are connected.
8. One device disconnects while another remains active.
9. Astrologer starts a break.
10. Break expires automatically.
11. Chat consultation starts.
12. Call consultation starts.
13. Consultation ends.
14. Two customers attempt simultaneous bookings.
15. Redis becomes unavailable.
16. Redis restarts.
17. Node.js server restarts.
18. Customer receives live status updates.
19. Unauthorized user attempts to modify presence.
20. Admin applies an availability override.

Test that existing authentication, wallet, payment, chat and consultation functionality remains operational.

# 16. DOCUMENTATION AND DELIVERABLES

After implementation, provide:

1. Complete list of files created.
2. Complete list of existing files modified.
3. Updated Prisma schema.
4. Safe migration SQL.
5. Redis configuration.
6. Socket.IO integration.
7. All REST API endpoints.
8. Request and response examples.
9. Socket.IO event documentation.
10. Swagger documentation.
11. Postman collection.
12. Unit and integration tests.
13. Environment variable documentation.
14. AWS Ubuntu installation commands.
15. PM2 deployment instructions.
16. Nginx WebSocket proxy configuration.
17. Frontend integration documentation for Google AI Studio.
18. Frontend integration documentation for Google Antigravity.

# 17. AWS UBUNTU DEPLOYMENT REQUIREMENTS

My backend is deployed on AWS Ubuntu.

Provide exact commands for:

- Installing Redis if not already installed.
- Configuring Redis securely.
- Starting and enabling Redis.
- Installing Node.js dependencies.
- Running Prisma migrations safely.
- Building TypeScript.
- Restarting the existing PM2 application.
- Checking application logs.
- Testing Redis connectivity.
- Testing Socket.IO connectivity.
- Configuring Nginx WebSocket proxy support.
- Verifying the production API.

Do not replace existing Nginx configuration blindly.

Inspect the current Nginx configuration before modifying it.

Preserve existing API routes and application availability.

Do not expose Redis port 6379 publicly.

Do not expose PostgreSQL port 5432 publicly unless specifically required by a secured private network architecture.

# 18. IMPLEMENTATION WORKFLOW

Work in these stages:

STAGE 1:
Inspect the complete existing backend and report the current architecture.

STAGE 2:
Prepare a detailed implementation plan and identify potential conflicts with existing modules.

STAGE 3:
Design the additive Prisma schema changes and migration.

STAGE 4:
Implement Redis and Socket.IO infrastructure.

STAGE 5:
Implement astrologer presence REST APIs.

STAGE 6:
Implement customer presence REST APIs.

STAGE 7:
Implement admin presence APIs.

STAGE 8:
Integrate with existing consultation, chat and call lifecycle.

STAGE 9:
Implement background jobs and reconciliation.

STAGE 10:
Implement tests and documentation.

STAGE 11:
Provide safe AWS deployment instructions.

Do not skip stages.

Do not make assumptions about existing database models.

If any existing implementation conflicts with the requirements, explain the conflict and propose a backward-compatible solution before modifying it.

## FINAL ACCEPTANCE CRITERIA

The implementation is complete only when:

- Astrologers can control their availability.
- Backend automatically detects expired sessions.
- Customers see live status updates without refreshing.
- Busy status is synchronized with consultation lifecycle.
- Multiple devices work correctly.
- Simultaneous booking conflicts are prevented.
- Redis and PostgreSQL remain consistent.
- Existing wallet, chat and payment functionality remains intact.
- The backend works after AWS Ubuntu restart.
- Socket.IO works through Nginx.
- All tests pass.

Build a secure, scalable, maintainable and production-ready implementation.

Do not just provide sample code or pseudocode. Implement the actual working code in the existing project, subject to the staged review and database safety requirements.