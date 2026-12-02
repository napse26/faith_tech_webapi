# Real-Time Astrologer Presence Management System — Deployment & Integration Guide

## 1. Status Priority Rules (Deterministic Engine)

`PresenceCalculatorService` calculates the effective customer-facing status using a strict 7-tier priority order so contradictory states cannot occur:

| Priority | Effective Status | Condition | Bookable (`canAcceptChat` / `canAcceptCall`) |
| :--- | :--- | :--- | :--- |
| **1** | `OFFLINE` | No valid active device session connected (`connectedDeviceCount === 0`) | `false` |
| **2** | `ON_BREAK` | Active, unexpired break (`is_on_break === true` and `break_expires_at > now` or `null`) | `false` |
| **3** | `ON_CHAT` | Active chat consultation (`current_consultation_type === 'CHAT'`) | `false` |
| **4** | `ON_CALL` | Active voice/call consultation (`current_consultation_type IN ('CALL', 'VOICE')`) | `false` |
| **5** | `BUSY` | Any other active consultation (`VIDEO`, `OTHER`) | `false` |
| **6** | `ONLINE` | Connected and availability preference enabled (`is_available === true`) | **`true`** |
| **7** | `AWAY` | Connected but availability preference disabled (`is_available === false`) | `false` |

> **Security Rule:** Frontends can **never** directly assign `BUSY`, `ON_CHAT`, or `ON_CALL`. These states are strictly controlled by backend consultation lifecycle events inside PostgreSQL row-locked transactions (`SELECT ... FOR UPDATE`).

---

## 2. Environment Variables

Add to `.env` (never commit secrets to Git):

```env
PORT=3000
DATABASE_URL="postgresql://..."
DIRECT_URL="postgresql://..."
JWT_ACCESS_SECRET="your-32-plus-char-secret"

# Redis Configuration
REDIS_URL="redis://127.0.0.1:6379"
REDIS_PASSWORD="strong_random_redis_password"

# Presence Timing (milliseconds)
HEARTBEAT_INTERVAL=15000
PRESENCE_TTL=45000
PRESENCE_RECONCILIATION_INTERVAL=30000

# CORS Allowlist (Production)
FRONTEND_ASTROLOGER_URL="https://astrologer.dharmadarshan.com"
FRONTEND_CUSTOMER_URL="https://app.dharmadarshan.com"
```

---

## 3. Socket.IO Events Documentation

### Connection Handshake
```ts
import { io } from 'socket.io-client';

const socket = io(API_BASE_URL, {
  auth: {
    token: accessToken,
    deviceId: persistentDeviceUuid
  },
  transports: ['websocket', 'polling']
});
```

### Rooms
- `astrologer:{astrologerId}` — Astrologer's connected devices
- `customer:{customerId}` — Customer's personal room
- `presence:astrologer:{astrologerId}` — Subscribed customers watching that astrologer
- `admin:presence` — Admin live monitoring room

### Client $\rightarrow$ Server Events
| Event | Payload | Authorization |
| :--- | :--- | :--- |
| `astrologer:availability:changed` | `{ "isAvailable": true }` | Approved Astrologer (JWT) |
| `astrologer:heartbeat` | `{ "deviceId": "DEVICE_UUID" }` | Approved Astrologer (JWT) |
| `astrologer:break:start` | `{ "reason": "Personal break", "durationMinutes": 30 }` | Approved Astrologer (JWT) |
| `astrologer:break:end` | `{ "deviceId": "DEVICE_UUID" }` | Approved Astrologer (JWT) |
| `customer:presence:subscribe` | `{ "astrologerIds": [1, 2, 5] }` | Authenticated Customer / User |
| `customer:presence:unsubscribe` | `{ "astrologerIds": [1] }` | Authenticated Customer / User |

### Server $\rightarrow$ Client Events
| Event | Payload |
| :--- | :--- |
| `astrologer:presence:snapshot` | `{ "astrologers": [{ "astrologerId": 5, "status": "ONLINE", "isAvailable": true, "canAcceptChat": true, "canAcceptCall": true, "lastSeenAt": null }], "timestamp": "..." }` |
| `astrologer:presence:updated` | `{ "astrologerId": 5, "status": "ON_CHAT", "previousStatus": "ONLINE", "isAvailable": false, "canAcceptChat": false, "canAcceptCall": false, "lastSeenAt": null, "timestamp": "..." }` |
| `astrologer:availability:updated` | `{ "astrologerId": 5, "isAvailable": true, "status": "ONLINE", "canAcceptChat": true, "canAcceptCall": true, "changedBy": "ASTROLOGER:42", "timestamp": "..." }` |
| `astrologer:consultation:started` | `{ "astrologerId": 5, "status": "ON_CHAT", "consultationType": "CHAT", "isAvailable": false, "canAcceptChat": false, "canAcceptCall": false, "timestamp": "..." }` |
| `astrologer:consultation:ended` | `{ "astrologerId": 5, "status": "ONLINE", "isAvailable": true, "canAcceptChat": true, "canAcceptCall": true, "timestamp": "..." }` |
| `astrologer:presence:reconnected` | `{ "astrologerId": 5, "status": "ONLINE", "connectedDeviceCount": 1, "timestamp": "..." }` |

---

## 4. AWS Ubuntu EC2 Production Deployment

### Step 1: Safe Database Backup (BEFORE Migration)
```bash
# Always take a PostgreSQL snapshot / pg_dump before deploying migrations
pg_dump "$DIRECT_URL" --format=custom --file="backup_$(date +%Y%m%d_%H%M%S).dump"
```

### Step 2: Install & Secure Redis on Ubuntu
```bash
sudo apt-get update
sudo apt-get install -y redis-server

# Bind strictly to localhost (never expose port 6379 publicly) and enable password auth
sudo cp /etc/redis/redis.conf /etc/redis/redis.conf.bak
sudo sed -i 's/^supervised .*/supervised systemd/' /etc/redis/redis.conf
sudo sed -i 's/^bind .*/bind 127.0.0.1 ::1/' /etc/redis/redis.conf
sudo sed -i 's/^protected-mode .*/protected-mode yes/' /etc/redis/redis.conf
# Set strong password (replace YOUR_STRONG_REDIS_PASSWORD)
echo "requirepass YOUR_STRONG_REDIS_PASSWORD" | sudo tee -a /etc/redis/redis.conf

sudo systemctl enable redis-server
sudo systemctl restart redis-server

# Verify Redis connectivity & confirm NOT listening on 0.0.0.0
redis-cli -a YOUR_STRONG_REDIS_PASSWORD ping
ss -tlnp | grep 6379
```

### Step 3: Deploy Application, Run Safe Additive Migration & Restart PM2
```bash
cd /path/to/faith_tech_webapi
git pull origin master
npm ci --omit=dev=false

# Apply safe additive SQL migration (idempotent, zero DROP/TRUNCATE)
psql "$DIRECT_URL" -f prisma/migrations/20261202_add_astrologer_presence/migration.sql

# Regenerate Prisma Client & compile TypeScript
npx prisma generate
npm run build

# Restart existing PM2 process cleanly
pm2 reload faithtech-api --update-env
pm2 save
pm2 logs faithtech-api --lines 100
```

### Step 4: Inspect & Update Nginx for Socket.IO WebSocket Proxy
```bash
# ALWAYS inspect existing Nginx site config first (never blindly overwrite!)
sudo nginx -T
ls -la /etc/nginx/sites-enabled/
sudo cp /etc/nginx/sites-available/faithtech-api /etc/nginx/sites-available/faithtech-api.bak
```

Add the `/socket.io/` location block inside your existing `server { ... }` block (preserving all existing `/api/` locations):

```nginx
    # Socket.IO WebSocket + Long-Polling proxy
    location /socket.io/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }
```

Test and reload Nginx safely:
```bash
sudo nginx -t && sudo systemctl reload nginx

# Verify REST readiness & Socket.IO handshake
curl -s https://your-domain.com/ready
curl -s "https://your-domain.com/socket.io/?EIO=4&transport=polling"
```

---

## 5. Frontend Integration Guides

### A. Astrologer Application (Google AI Studio)
1. Persist a stable `deviceId` in `localStorage` (`crypto.randomUUID()`).
2. Connect Socket.IO with `auth: { token, deviceId }`.
3. Call `POST /api/v1/astrologer/presence/online` with `{ deviceId }` when astrologer toggles **Go Online**.
4. Run a `setInterval(..., 15000)` heartbeat emitting `socket.emit('astrologer:heartbeat', { deviceId })` (or calling `POST /api/v1/astrologer/presence/heartbeat` if socket is temporarily reconnecting).
5. Listen to `astrologer:availability:updated`, `astrologer:consultation:started`, `astrologer:consultation:ended`, and `astrologer:presence:reconnected` to render live status pill without trusting local optimistic state.
6. Call `POST /api/v1/astrologer/presence/offline` with `{ deviceId }` on logout (does not drop other logged-in devices unless `allDevices: true`).

### B. Customer Application (Google Antigravity)
1. Fetch initial astrologer list via `GET /api/v1/astrologers` or `GET /api/v1/astrologers/online`.
2. Connect Socket.IO with `auth: { token }`.
3. Emit `socket.emit('customer:presence:subscribe', { astrologerIds: visibleIds })` whenever the visible astrologer cards change, and emit `customer:presence:unsubscribe` on unmount/scroll-out.
4. Listen to `astrologer:presence:snapshot` (initial batch sync) and `astrologer:presence:updated` (real-time delta updates) to update badge colors (`ONLINE` green, `ON_CHAT`/`ON_CALL`/`BUSY` amber, `ON_BREAK`/`AWAY` yellow, `OFFLINE` gray) and toggle **Chat Now / Call Now** buttons using `canAcceptChat` and `canAcceptCall`.
