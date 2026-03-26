# Food GPT — Restaurant discovery & reservation platform

This repository implements a **WhatsApp-first** concierge that helps users find restaurants (via TripAdvisor-backed search) and **queues** reservation work through **asynchronous job pipelines** (Google Cloud Pub/Sub) and **Firestore** for durable state and idempotency.

The system is designed so that **user-facing latency stays low** (quick acknowledgment on WhatsApp) while **heavy work** (TripAdvisor calls, HTML scraping, browser automation) runs in background workers.

---

## Table of contents

1. [High-level architecture](#1-high-level-architecture)
2. [End-to-end flows (detailed)](#2-end-to-end-flows-detailed)
3. [Firestore data model](#3-firestore-data-model)
4. [Pub/Sub topics & message contracts](#4-pubsub-topics--message-contracts)
5. [Cloud Functions inventory](#5-cloud-functions-inventory)
6. [External services](#6-external-services)
7. [Configuration & secrets](#7-configuration--secrets)
8. [Local development (Firebase emulators)](#8-local-development-firebase-emulators)
9. [Technical design document (TDD)](#9-technical-design-document-tdd)
10. [Repository map (functions)](#10-repository-map-functions)

---

## 1. High-level architecture

### 1.1 Context

| Concern | Implementation |
|--------|------------------|
| Inbound user channel | Twilio WhatsApp webhook → `twilioWebhook` |
| Conversation memory | Firestore `conversations/{userId}` |
| Discovery / intent | Vertex AI (Gemini) + structured tools (`findRestaurant`, `reserveRestaurant`, `noAction`) |
| Search results formatting | Separate “restaurant agent” model formats TripAdvisor JSON → WhatsApp copy |
| Async work orchestration | Pub/Sub topics: `restaurant-jobs`, `restaurant-ingestion-jobs`, `chrome-reservation-jobs` |
| Venue metadata cache | Firestore `tripadvisor_locations/{locationId}` |
| Reservation intent durability | Firestore `reservation_queue/{deterministicId}` |
| Direct / Tock-style automation | Firestore `chrome_reservation_queue` + Pub/Sub + [Browser Use Cloud](https://browser-use.com/) task API |

### 1.2 Control-plane vs data-plane

- **Control plane**: Functions that accept webhooks, write conversation state, and **publish** jobs.
- **Data plane**: Pub/Sub consumers that perform I/O-heavy steps (TripAdvisor, scraping, browser task creation).

### 1.3 Logical architecture (Mermaid)

```mermaid
flowchart TB
  subgraph userChannel [User channel]
    WA[WhatsApp user]
  end

  subgraph ingress [Ingress]
    TW[twilioWebhook]
    OB[deliverOutboundSms]
  end

  subgraph llm [Model layer]
    DA[Discovery agent Vertex]
    RA[Restaurant formatter Vertex]
  end

  subgraph firestore [Firestore]
    CV[conversations]
    RQ[reservation_queue]
    TA[tripadvisor_locations]
    CQ[chrome_reservation_queue]
  end

  subgraph pubsub [Pub Sub]
    T1[restaurant-jobs]
    T2[restaurant-ingestion-jobs]
    T3[chrome-reservation-jobs]
  end

  subgraph workers [Workers]
    W1[processRestaurantQueue]
    W2[processRestaurantIngestionQueue]
    W3[processChromeReservationQueue]
  end

  subgraph external [External APIs]
    TRIP[TripAdvisor Content API]
    BU[Browser Use Cloud API]
    TWAPI[Twilio Messaging API]
  end

  WA --> TW
  TW --> CV
  TW --> DA
  DA --> TW
  TW --> T1
  OB --> TWAPI
  CV --> OB

  T1 --> W1
  W1 --> TRIP
  W1 --> RA
  W1 --> RQ
  W1 --> T2

  T2 --> W2
  W2 --> TRIP
  W2 --> TA
  W2 --> T3

  T3 --> W3
  W3 --> CQ
  W3 --> RQ
  W3 --> BU
```

---

## 2. End-to-end flows (detailed)

### 2.1 Flow A — Browse restaurants (`findRestaurant`)

**Trigger:** User message via WhatsApp → `twilioWebhook`.

**Steps:**

1. **Load history** from `conversations/{userId}` (roles, parts; recap may be prepended for long threads).
2. **Call discovery model** with tools (`functions/constants.js` → `discoveryAgentInstructions`, `tools`).
3. If the model selects **`findRestaurant`**:
   - `replyComposer` validates location + `reservationWhen`, then **`publishRestaurantJob`** → Pub/Sub topic **`restaurant-jobs`**, envelope `type: "search"`.
4. **`processRestaurantQueue`** consumes the message and runs **`handleRestaurantSearchJob`**:
   - Calls TripAdvisor search (+ optional per-venue details cache in `tripadvisor_locations`).
   - Formats a WhatsApp list via **`formatRestaurantListSms`** (formatter model).
   - Appends outbound model message to `conversations/{userId}`.
5. **`deliverOutboundSms`** (naming legacy: channel is WhatsApp) observes the conversation write and sends via Twilio when not yet delivered.

**Failure behavior:** TripAdvisor errors can **re-publish** the same search job with decremented `tripAdvisorRetriesRemaining` (no extra user message on retry path until exhausted).

---

### 2.2 Flow B — Reserve a specific venue (`reserveRestaurant`)

**Trigger:** User picks a listed venue (or names one) → discovery model calls **`reserveRestaurant`**.

**Steps:**

1. `replyComposer` validates **`restaurantName`**, **`restaurantCity`**, **`reservationWhen`**, and **`email`** (required for downstream booking surfaces).
2. **`publishRestaurantReservationJob`** → **`restaurant-jobs`**, envelope `type: "reservation"`.
3. **`processRestaurantQueue`** → **`handleRestaurantReservationJob`**:
   - Optionally loads TripAdvisor **location details** if `tripAdvisorLocationId` is present (summary for logs / future booking).
   - **`enqueueReservationQueueDocIfNew`** writes **`reservation_queue/{docId}`**:
     - **Document id** is deterministic: SHA-256 of `userId`, `reservationWhen`, normalized `restaurantName` (see `functions/utils/reservationQueueFirestore.js`).
     - **Idempotency:** first write **creates**; duplicate logical reservations while **not terminal** **merge** fresh fields and increment resend metadata.
   - If created **or** reopened (non-terminal duplicate): **`runReservationQueueFollowUp`** (`functions/services/reservationQueue/reservationQueueFollowUp.js`):
     - If `tripAdvisorLocationId` missing → skip ingestion publish.
     - If `tripadvisor_locations/{id}` already has **`reservation_type`** populated → skip ingestion publish.
     - Else **`publishRestaurantIngestionJob`** → **`restaurant-ingestion-jobs`**.

**Terminal statuses** for reservation queue duplicates (no merge / no follow-up re-open behavior): `completed`, `cancelled`, `fulfilled`, `failed` (see `RESERVATION_QUEUE_TERMINAL_STATUSES` in `functions/constants.js`).

---

### 2.3 Flow C — Restaurant ingestion (classify booking provider)

**Trigger:** `publishRestaurantIngestionJob` after a reservation is queued and location still needs classification.

**Steps:**

1. **`processRestaurantIngestionQueue`** → **`handleRestaurantIngestionJob`**:
   - Skip if `tripadvisor_locations/{locationId}` already has **`reservation_type`**.
   - Load TripAdvisor **details** (Firestore cache or Content API) and extract candidate URLs (`website`, `web_url`, `url`).
   - Build a **ordered URL list**: base URLs first, then for each origin append **`/reservations`**, **`/reservation`**, **`/reserve`**, **`/booking`**, **`/book`** (see `functions/constants/restaurantBookingProviders.js`).
   - For each URL (until a provider match): `axios` fetch + `cheerio` parse; match known providers (OpenTable, Resy, SevenRooms, TheFork, Tock, Bookatable).
   - Persist on **`tripadvisor_locations/{locationId}`**:
     - **`reservation_type`**: provider name, **`none`** if no match on any fetched page, **`unknown`** if scrape/URLs failed, **`direct`** when raw detection is **Tock** (while **`reservationBookingProvider`** retains `Tock`).
   - **If provider is `Tock`:**
     - Ensure **`reservation_queue`** email: read `reservationId` job field when present.
     - **`enqueueChromeReservationQueueDocIfNew`** creates **`chrome_reservation_queue/{chromeDocId}`** if absent:
       - **Chrome doc id**: SHA-256 of `tripAdvisorLocationId` + separator + `sourceUrl` + separator + `reservationId`.
     - If chrome doc was **newly created**: **`publishChromeReservationJob`** → **`chrome-reservation-jobs`**.

---

### 2.4 Flow D — Chrome / Browser Use automation

**Trigger:** Pub/Sub **`chrome-reservation-jobs`** message.

**Steps:**

1. **`processChromeReservationQueue`** parses envelope `type: "chrome-reservation"` + `chromeReservationDocId`.
2. **Transactional guard:** only proceed if Firestore doc exists and **`status === "pending"`**, then set **`agent_requested`**.
3. Load **`chrome_reservation_queue/{id}`** and related **`reservation_queue/{reservationId}`** for **`email`**, party size, time text, etc.
4. **`handleChromeReservationJob`**:
   - Primary path: **Browser Use Cloud** `POST /tasks` on `https://api.browser-use.com/api/v2` with header **`X-Browser-Use-API-Key`** (see Browser Use product site [browser-use.com](https://browser-use.com/) and their API docs for task lifecycle).
   - Optional legacy: **`BROWSER_USE_CLOUD_AGENT_URL`** for a custom HTTP receiver.
5. Update chrome queue doc: **`agent_created`** + task/session ids, or **`agent_failed`**.

**Operational note:** Re-drive by publishing another Pub/Sub message **only** if the chrome doc is back to **`pending`** (consumer intentionally ignores non-pending docs to avoid duplicate agent runs).

---

### 2.5 Flow E — Outbound WhatsApp delivery

**Trigger:** Firestore write to `conversations/{userId}`.

**Steps:**

1. **`deliverOutboundSms`** scans `contents[]` for outbound model messages without `smsDelivered`.
2. Sends body via Twilio (`functions/utils/twilioSms.js`); marks delivered on conversation doc.

---

## 3. Firestore data model

### 3.1 `conversations/{userId}`

- **Purpose:** Message thread for Vertex + Twilio.
- **Relevant fields:** `contents[]` entries with `role`, `parts[]`, `direction`, `smsDelivered` (delivery flag name is historical).

### 3.2 `reservation_queue/{reservationDocId}`

- **Purpose:** Durable reservation request keyed by **stable hash** of user + time + restaurant name.
- **Written by:** `enqueueReservationQueueDocIfNew` (`functions/utils/reservationQueueFirestore.js`).
- **Typical fields:** `userId`, reservation facts (`restaurantName`, `restaurantCity`, `partySize`, `reservationWhen`, `email`, optional `tripAdvisorLocationId`, `tripAdvisorUrl`, `notes`), `tripAdvisorSummary`, `status`, timestamps, resend counters when reopened.

### 3.3 `tripadvisor_locations/{tripAdvisorLocationId}`

- **Purpose:** Cache TripAdvisor **`/location/{id}/details`** JSON under `details`, plus **derived booking classification** after ingestion.
- **Key derived fields:** `reservation_type`, `reservationBookingProvider`, `reservationIngestionSourceUrl`, `reservationIngestionUpdatedAt`, optional error fields.

### 3.4 `chrome_reservation_queue/{chromeDocId}`

- **Purpose:** Idempotency + **status machine** for Browser Use tasks linked to a specific scrape URL + reservation.
- **Typical fields:** `tripAdvisorLocationId`, `sourceUrl`, `detectedProvider`, `reservationType`, `reservationId`, `email`, `status` (`pending` → `agent_requested` → `agent_created` | `agent_failed`), Browser Use ids on success.

---

## 4. Pub/Sub topics & message contracts

All payloads are **JSON UTF-8** strings published as Pub/Sub **binary** `data` (Functions decode base64).

### 4.1 `restaurant-jobs`

| `type` | Purpose | Required fields |
|--------|---------|-----------------|
| `search` | TripAdvisor search + WhatsApp list | `userId`, `search_term`, `address_string`, `reservationWhen`, … |
| `reservation` | Enqueue reservation + follow-up ingestion orchestration | `userId`, `restaurantName`, `restaurantCity`, `reservationWhen`, `partySize`, **`email`**, optional `tripAdvisorLocationId`, … |

Publisher: `functions/pubsub/publisher.js` (`publishRestaurantJob`, `publishRestaurantReservationJob`).

Consumer: `processRestaurantQueue` → `functions/handlers/processRestaurantQueue.js`.

---

### 4.2 `restaurant-ingestion-jobs`

Envelope:

```json
{
  "type": "ingestion",
  "tripAdvisorLocationId": "4473349",
  "reservationId": "optional-reservation-queue-doc-id"
}
```

Publisher: `publishRestaurantIngestionJob`.

Consumer: `processRestaurantIngestionQueue` → `functions/handlers/processRestaurantIngestionQueue.js`.

---

### 4.3 `chrome-reservation-jobs`

Envelope:

```json
{
  "type": "chrome-reservation",
  "chromeReservationDocId": "<Firestore document id>"
}
```

Publisher: `publishChromeReservationJob`.

Consumer: `processChromeReservationQueue` → `functions/handlers/processChromeReservationQueue.js`.

---

## 5. Cloud Functions inventory

| Export | Type | Responsibility |
|--------|------|----------------|
| `twilioWebhook` | HTTPS (Twilio) | Inbound WhatsApp, model turn, enqueue Pub/Sub jobs |
| `deliverOutboundSms` | Firestore trigger (`conversations/{userId}`) | Deliver outbound messages via Twilio |
| `processRestaurantQueue` | Pub/Sub (`restaurant-jobs`) | Search + reservation workers |
| `processRestaurantIngestionQueue` | Pub/Sub (`restaurant-ingestion-jobs`) | Scrape/classify providers; enqueue chrome jobs |
| `processChromeReservationQueue` | Pub/Sub (`chrome-reservation-jobs`) | Create Browser Use tasks; update chrome doc status |

**Note:** `functions/handlers/onReservationQueueCreate.js` and `functions/handlers/onChromeReservationQueueCreate.js` exist as **historical / optional** handlers but are **not exported** from `functions/index.js` — production orchestration is **Pub/Sub + workers**, not Firestore `onCreate` triggers.

---

## 6. External services

| Service | Role |
|---------|------|
| **Twilio** | WhatsApp ingress/egress |
| **Google Vertex AI** | Discovery + restaurant list formatting |
| **TripAdvisor Content API** | Location search + details |
| **Browser Use Cloud** | Hosted browser agents / task API for direct-booking flows ([browser-use.com](https://browser-use.com/)) |

---

## 7. Configuration & secrets

Documented environment variables (non-exhaustive; see code for full set):

| Variable | Used by |
|---------|---------|
| Twilio / WhatsApp credentials | `twilioWebhook`, `deliverOutboundSms`, `twilioSms.js` |
| Vertex / GCP project | Model clients (`functions/utils/model.js` and related) |
| TripAdvisor API key(s) | `tripAdvisorCredentials.js`, `tripAdvisorSearch.js`, `tripAdvisorLocationCache.js` |
| `BROWSER_USE_CLOUD_API_KEY` | Browser Use Cloud auth (`handleChromeReservationJob`) |
| `BROWSER_USE_CLOUD_BASE_URL` | Optional override (defaults to `https://api.browser-use.com/api/v2`) |
| `BROWSER_USE_CLOUD_AGENT_URL` | Optional legacy HTTP sink for tests/custom agent |

Use Firebase **params** / Secret Manager for production; `.env.local` is common for emulators (not committed).

---

## 8. Local development (Firebase emulators)

From repo root, typical ports (`firebase.json`):

| Emulator | Port |
|----------|------|
| Functions | 5001 |
| Firestore | 8080 |
| Pub/Sub | 8085 |

### 8.1 Example — publish a reservation job (Pub/Sub emulator)

Payload must be **base64** of the JSON envelope (not log lines).

```bash
DATA=$(printf '%s' '{"type":"reservation","userId":"whatsapp:+1...","restaurantName":"...","restaurantCity":"...","reservationWhen":"tomorrow night","partySize":2,"email":"user@example.com","tripAdvisorLocationId":"4473349"}' | base64 | tr -d '\n')

curl --location 'http://localhost:8085/v1/projects/<project-id>/topics/restaurant-jobs:publish' \
  --header 'Content-Type: application/json' \
  --data "{\"messages\":[{\"data\":\"$DATA\"}]}"
```

### 8.2 Example — publish a chrome job

```bash
DATA=$(printf '%s' '{"type":"chrome-reservation","chromeReservationDocId":"<firestore-chrome-doc-id>"}' | base64 | tr -d '\n')

curl --location 'http://localhost:8085/v1/projects/<project-id>/topics/chrome-reservation-jobs:publish' \
  --header 'Content-Type: application/json' \
  --data "{\"messages\":[{\"data\":\"$DATA\"}]}"
```

The **`chromeReservationDocId`** is the Firestore document id under `chrome_reservation_queue` (or SHA-256 per `chromeReservationQueueDocId` in code). The consumer only acts when that doc’s **`status` is `pending`**.

---

## 9. Technical design document (TDD)

> In this document, **TDD** means **Technical Design Document** (architecture specification), not “test-driven development.”

### 9.1 Problem statement

Build a WhatsApp assistant that:

- Helps users **discover** restaurants in an area/time window.
- Captures **structured reservation intent** (venue, city, time, party, **email**).
- Offloads slow/unreliable steps (third-party APIs, scraping, headless booking) to **async workers**.
- Remains **idempotent** under duplicate user taps and Pub/Sub **at-least-once** delivery.

### 9.2 Quality attributes (non-functional requirements)

| Attribute | Target approach |
|-----------|-----------------|
| **Responsiveness** | Acknowledge quickly; heavy work in Pub/Sub |
| **Reliability** | Retries for TripAdvisor search; transactional creates where needed |
| **Idempotency** | Hash-based Firestore doc ids; skip ingestion when `reservation_type` exists; chrome consumer guarded by `pending` → `agent_requested` transition |
| **Observability** | Structured logs via `pino` (`functions/utils/logger.js`) with `step` fields |
| **Extensibility** | Provider regex list; tool schema in `constants.js`; workers isolated under `services/` |

### 9.3 Major design decisions (ADR-style)

1. **Pub/Sub as the orchestration backbone**  
   **Decision:** Use topics for search, reservation-side effects ingestion, and chrome automation.  
   **Rationale:** Decouples Twilio request latency from scraping/browser tasks; natural retry semantics; aligns with Cloud Functions v2.  
   **Trade-off:** More moving parts; requires disciplined message contracts and idempotency.

2. **Firestore for durable “intent” and cache, not for triggering compute**  
   **Decision:** Stop exporting Firestore `onCreate` triggers for `reservation_queue` and `chrome_reservation_queue` in `index.js`; drive follow-up from workers or Pub/Sub consumers.  
   **Rationale:** Single orchestration pattern (messages); avoids duplicate triggers when docs are merged/updated.  
   **Trade-off:** Must remember to publish jobs explicitly after writes.

3. **Deterministic reservation queue IDs**  
   **Decision:** Hash `(userId, reservationWhen, restaurantName)`.  
   **Rationale:** Natural dedupe key matching “same booking intent.”  
   **Trade-off:** Two different bookings with identical triple collide — acceptable only if product defines that as the same reservation.

4. **TripAdvisor location as system of record for “how to book”**  
   **Decision:** Classify providers by scraping venue pages linked from TripAdvisor details.  
   **Rationale:** User journey often starts from discovery; Tock/direct sites need automation.  
   **Trade-off:** Scraping is fragile; mitigated via URL fan-out (`/reservations`, etc.) and provider regex list.

5. **Browser Use Cloud for headless booking**  
   **Decision:** Create tasks via HTTP API with natural-language instruction + `startUrl`.  
   **Rationale:** Outsourcing CAPTCHA/stealth/browser infra ([Browser Use](https://browser-use.com/)).  
   **Trade-off:** Cost + external dependency; must store task ids and handle failures.

### 9.4 Threats & mitigations

| Risk | Mitigation |
|------|------------|
| **Scrape/SSRF abuse** | URLs originate from TripAdvisor details; still validate `http(s)` in code paths |
| **Duplicate Pub/Sub deliveries** | Transactional state transitions (`pending` only), deterministic Firestore ids |
| **PII in logs** | Prefer structured fields; avoid logging full payloads |
| **Model tool misuse** | Strict tool schema; server-side validation before publish |

### 9.5 Future evolution (recommended)

- **Hardening:** Formal JSON schema validation at each consumer boundary.
- **Observability:** Correlate Twilio SID / `userId` / `reservationDocId` / `tripAdvisorLocationId` / Browser Use `taskId` in one trace id.
- **Booking outcome loop:** Poll Browser Use task status (`GET /tasks/{id}/status` per their API docs) and write back to `reservation_queue` + notify user on WhatsApp.
- **Remove dead code:** If Firestore trigger handler files remain unused long-term, delete them to reduce confusion.

---

## 10. Repository map (functions)

| Path | Role |
|------|------|
| `functions/index.js` | Cloud Function exports |
| `functions/handlers/` | Firebase triggers + Pub/Sub entrypoints |
| `functions/pubsub/publisher.js` | Pub/Sub publishers + topic names |
| `functions/services/twilioWebhook/` | Webhook orchestration + reply composition |
| `functions/services/restaurantQueue/` | Search/reservation workers |
| `functions/services/reservationQueue/` | Reservation follow-up (ingestion publish rules) |
| `functions/services/restaurantIngestion/` | Scrape + provider detection |
| `functions/services/chromeReservation/` | Browser Use integration |
| `functions/utils/` | Firestore helpers, TripAdvisor, logging, hashing |
| `functions/constants/` | WhatsApp copy, provider URL patterns |

---

## License / ownership

Add your license and team contacts here as appropriate.
