# KIAL AVSEC — Full system documentation

This document describes how the **KIAL Aviation Security Data Management** system works end-to-end: information flow, technology choices, and a **file-by-file** map of the **backend** and **web frontend**. The repository also contains a **`mobile/`** Expo app (summarized at the end); it was not part of the original web-frontend scope but shares the same API patterns.

---

## 1. High-level architecture

```mermaid
flowchart LR
  subgraph client [Web client]
    ViteReact[Vite + React]
  end
  subgraph api [Backend API]
    Express[Express 5]
    JWT[JWT auth]
    Prisma[Prisma + PostgreSQL]
  end
  subgraph storage [Persistence and files]
    PG[(PostgreSQL)]
    Uploads[uploads/ documents]
  end
  subgraph jobs [Background]
    Cron[node-cron]
    Mail[Nodemailer SMTP]
  end
  ViteReact -->|HTTPS JSON multipart| Express
  Express --> JWT
  Express --> Prisma
  Prisma --> PG
  Express --> Uploads
  Cron --> Prisma
  Cron --> Mail
```

- **Web UI** talks to **`/api/*`** on the Node server (or via Vite dev proxy to port 5000).
- **Authentication**: JWT in `Authorization: Bearer <token>`; payload includes `userId` and `role`.
- **Authorization**: `authMiddleware.protect` loads the user and sets `req.user` (`id`, `email`, `role`, `fullName`, `entityId`). Route-level `restrictTo(...roles)` enforces CSO / ENTITY_HEAD / STAFF.
- **Data**: PostgreSQL via **Prisma** with the `@prisma/adapter-pg` driver pool.
- **Files**: Certificate and import files land under `uploads/`; documents under `uploads/documents/`, served at **`/uploads`** with CSP/frame rules for local preview.

---

## 2. Technology stack

### 2.1 Backend (`backend/`)

| Layer | Technology |
|--------|------------|
| Runtime | Node.js |
| HTTP | Express **5.x** |
| ORM | Prisma **7.x** + `@prisma/adapter-pg` |
| Database | PostgreSQL (`pg`) |
| Auth | `jsonwebtoken`, `bcryptjs` |
| Validation | `express-validator` |
| Security / ops | `helmet`, `cors`, `morgan`, `express-rate-limit` (limiters present; general/auth limiters commented out in `app.js`) |
| Uploads | `multer` (Excel vs documents — two middlewares) |
| Email | `nodemailer` (via `src/config/mailer.js`) |
| Scheduling | `node-cron` |
| Dates | `date-fns` |
| Excel | `xlsx` |
| Package manager | `pnpm` |

### 2.2 Web frontend (`frontend/`)

| Layer | Technology |
|--------|------------|
| Build | Vite **5.x** |
| UI | React **18.x** |
| Routing | `react-router-dom` **6.x** |
| HTTP | `axios` |
| Styling | Tailwind CSS **4.x** (PostCSS), `index.css` |
| Icons | `lucide-react` |
| Charts | `chart.js`, `react-chartjs-2`, `recharts` |
| PDF | `jspdf`, `jspdf-autotable` |
| Dates | `date-fns` |

### 2.3 Infrastructure / delivery

- **Backend Docker**: `backend/Dockerfile` — Node 20 Alpine, `pnpm`, `prisma generate`, `pnpm start`.
- **Frontend Docker**: `frontend/Dockerfile` — multi-stage build, **nginx:alpine** serves `dist/`, `nginx.conf` proxies `/api` and `/uploads` to `backend:5000`.

---

## 3. Information flow and workflows

### 3.1 Login and session

1. **POST** `/api/auth/login` with `{ email, password }`.
2. `authController.login` validates, loads `User` with `staffProfile` and `managedEntity`, checks `passwordHash`, issues JWT via `authService.generateToken(userId, role)`.
3. Response includes `token` and a minimal `user` object including **`entityId`** (from managed entity or staff’s entity).
4. Frontend stores `token` and `user` in **`localStorage`** (`AuthContext`). Axios attaches `Authorization` on every request (`services/api.js`).
5. **401** responses clear storage and redirect to `/login`.

**Note:** The frontend defines `authAPI.getProfile` as **GET `/auth/profile`** and **PUT `/auth/change-password`**, while the backend exposes **GET `/auth/me`** and **POST `/auth/change-password`**. The login path is aligned; profile/password clients may need route/method fixes if those features are used.

### 3.2 Role-based routing (web)

- **`/`** → `DashboardRouter` sends CSO → `/cso/dashboard`, ENTITY_HEAD → `/entity/:entityId/dashboard`, STAFF → `/staff/profile`.
- Routes wrap content in **`ProtectedRoute`** (+ optional `allowedRoles`) and **`Layout`** (sidebar, mobile drawer).

### 3.3 CSO (admin) workflow

- CSO uses **`/api/admin/*`** (all behind `protect` + `restrictTo("CSO")` except where another role is explicitly allowed, e.g. **GET** `/admin/staff/:id` allows ENTITY_HEAD for shared staff detail).
- Capabilities include: dashboard stats, full CRUD on entities and staff, direct certificate CRUD (approved immediately), entity certificates, configured certificate types, Excel import/export, document upload, audit logs, and **global approval queue** (`ApprovalRequest` model) via `globalApprovalController`.

### 3.4 Entity head workflow

- Entity routes: **`/api/entities/...`** and **`/api/entity/...`** both mount the **same** `entityRoutes` router (`app.js`).
- Entity head’s `entityId` comes from **`req.user.entityId`** (JWT user’s linked `managedEntity` or staff entity — for ENTITY_HEAD it is the managed entity).
- **Staff create/update** from entity side creates **`ApprovalRequest`** rows and sets staff **`status`** to `PENDING` for changes; CSO approves via `globalApprovalController.reviewApprovalRequest`, which applies `payload` to the correct Prisma model in a transaction.
- **Certificates** created/updated by entity head are **`PENDING`** until CSO approves (same approval system). **Delete** operations for certificates (and some other cases) may bypass the approval queue per controller logic.

### 3.5 Staff (self-service) workflow

- **`/api/staff/*`**: profile read/update (updates go through **ApprovalRequest** + `Staff` status `PENDING`), certificate CRUD with pending approvals for create/update.

### 3.6 Approval model (global)

- Table **`ApprovalRequest`**: `entityType` (`Staff` | `Entity` | `Certificate` | `EntityCertificate`), `entityId`, `action` (`CREATE` | `UPDATE` | `DELETE`), `payload` (JSON), `status`, `requestedBy`, `reviewedBy`, timestamps.
- **GET** pending/history: `globalApprovalController.getPendingRequests` (enriches with `currentData`, purges orphaned requests), `getRequestHistory`.
- **PUT** `/api/approvals/:id` or `/api/admin/approvals/:id`: `reviewApprovalRequest` — on **APPROVED**, maps `entityType` to Prisma delegate name (e.g. `Certificate` → `certificate`) and applies update/create/delete rules; on **REJECTED** + **CREATE**, deletes the pending record.

### 3.7 Email and cron

- **`cronService.startCronJobs`**: daily at 9:00, loads expiring **staff** and **entity** certificates (approved, within 30 days), buckets by urgency (7 / 14 / 30 days), sends **`sendExpiryAlert`** (entity ASCO) or **`sendStaffExpiryAlert`** (KIAL staff with user email).
- **`emailService`**: HTML/text templates for expiry and certificate approval notifications (`sendApprovalNotification`).

### 3.8 File uploads

- **Excel imports**: `uploadMiddleware` → `uploads/` (temporary); controller deletes file after parsing.
- **Documents**: `docUploadMiddleware` → `uploads/documents/<timestamp-random>.<ext>`; DB stores path like `/uploads/documents/...`.
- **`fileHelper.deleteUploadedFile`**: deletes local files under `uploads/` only (skips `http` URLs).

---

## 4. Data model (Prisma) — conceptual

Defined in `backend/prisma/schema.prisma`:

- **`User`**: login identity; `Role` enum `CSO` | `ENTITY_HEAD` | `STAFF`; links to `Entity` (as ASCO), `Staff` (profile), audit and approvals.
- **`Entity`**: organization record, compliance dates, ASCO/KIAL PoC fields, optional `password` (plaintext reference for CSO), `ascoUserId` unique link to `User`.
- **`Staff`**: person; optional `entityId`, optional `userId`; certificates; `zones` string array; `ApprovalStatus`.
- **`Certificate`**: per-staff certificate; `type` string; validity and document URL; optional `proposed*` for renewal flow; `ApprovalStatus`.
- **`EntityCertificate`**: organization-level certificate documents/dates.
- **`AuditLog`**: `action`, `userId`, `timestamp`.
- **`ApprovalRequest`**: generic workflow queue (see §3.6).
- **`ConfiguredCertificateType`**: admin-configured types for UI dropdowns (`applicableTo`, `department`).

Migrations live under `backend/prisma/migrations/` (init, AVSEC courses, entity certificates, schema normalization, indexes, staff password, etc.).

---

## 5. Backend — every file and folder

Paths relative to `backend/`.

Operational note:

- Many backend modules create their own `PrismaClient` and `pg.Pool` instance (`controllers`, `services`, scripts, and some utils). That works functionally, but it means database connection usage is spread across files rather than centralized in one reusable client module.
- Several approval flows coexist: the current routed CSO approval queue uses `globalApprovalController` and the `ApprovalRequest` table, while older certificate-only approval helpers still exist in `adminController.js` and `approvalController.js`.

### 5.1 Runtime entry files

#### `server.js`

This is the backend process entry point.

- Loads environment variables with `dotenv.config()`.
- Imports the Express app from `src/app.js`.
- Imports `startCronJobs` from `src/services/cronService.js`.
- Checks `JWT_SECRET`:
  - In production, if `JWT_SECRET` is missing, it logs a fatal error and exits.
  - In non-production, if `JWT_SECRET` is missing, it logs a warning and the auth code falls back to the hardcoded development secret.
- Reads `PORT` from the environment, defaulting to `5000`.
- Starts the HTTP server with `app.listen(PORT, ...)`.
- Prints the local API base URL and whether SMTP is configured.
- Starts expiry reminder cron jobs unless `ENABLE_CRON=false`.

How it connects:

- `server.js` does not define routes itself. It delegates all HTTP behavior to `src/app.js`.
- It is the only place where background cron jobs are started automatically for normal server runs.

#### `src/app.js`

This file builds and exports the Express app object.

Main setup:

- Imports Express, CORS, Helmet, Morgan, `express-rate-limit`, auth middleware, error middleware, and all route modules.
- Calls `app.set('trust proxy', 1)` so Express respects proxy headers. This matters when running behind ngrok, nginx, or another reverse proxy.
- Defines two rate limiters:
  - `generalLimiter`: intended for normal API traffic.
  - `authLimiter`: intended for login/register traffic.
  - Both are currently commented out, so rate limiting is configured but not active.
- Applies:
  - `cors()` for cross-origin frontend calls.
  - `helmet()` for security headers, with custom `frame-ancestors` and `crossOriginResourcePolicy` so uploaded documents can be previewed in iframes during local development.
  - `morgan("dev")` request logging.
  - JSON and URL-encoded body parsers.
- Serves `/uploads` statically from the `uploads` folder and removes/overrides headers so PDFs/images can be embedded in the frontend `DocumentPreview` iframe.
- Defines `GET /health`, returning `{ status: "ok", message: "Server is running" }`.

Route mounting:

- Public:
  - `/api/auth` → `src/routes/authRoutes.js`
- Protected by `authMiddleware.protect`:
  - `/api/admin` → `src/routes/adminRoutes.js`
  - `/api/entities` → `src/routes/entityRoutes.js`
  - `/api/entity` → `src/routes/entityRoutes.js`
  - `/api/staff` → `src/routes/staffRoutes.js`
  - `/api/approvals` → `src/routes/approvalRoutes.js`

Request flow:

1. Request enters `app.js`.
2. Global middleware runs.
3. If route is protected, `authMiddleware.protect` verifies JWT and sets `req.user`.
4. Route-specific `restrictTo(...)` checks role.
5. Controller performs Prisma/file/email logic.
6. Errors go to `errorMiddleware`.

404 behavior:

- Any unmatched route returns JSON:
  - `success: false`
  - `message: "Endpoint not found"`

### 5.2 Route files

#### `src/routes/authRoutes.js`

This router contains login, registration, current-user, password, and certificate-type routes.

Imports:

- `express.Router()`
- `body` validators from `express-validator`
- `authController`
- `authMiddleware`

Validation arrays:

- `registerValidation`
  - Validates `email` as email and normalizes it.
  - Requires password length >= 6.
  - Requires non-empty `fullName`.
  - Requires `role` to be one of `CSO`, `ENTITY_HEAD`, `STAFF`.
- `loginValidation`
  - Validates and normalizes `email`.
  - Requires non-empty `password`.
- `passwordChangeValidation`
  - Requires `currentPassword`.
  - Requires `newPassword` length >= 6.
  - Confirms `confirmPassword` matches `newPassword`.

Routes:

- `POST /api/auth/register`
  - Uses `registerValidation`.
  - Calls `authController.register`.
  - Public route.
- `POST /api/auth/login`
  - Uses `loginValidation`.
  - Calls `authController.login`.
  - Public route.
- `GET /api/auth/me`
  - Uses `authMiddleware.protect`.
  - Calls `authController.getMe`.
  - Returns current user with related profile/entity data.
- `POST /api/auth/change-password`
  - Uses `authMiddleware.protect`.
  - Uses `passwordChangeValidation`.
  - Calls `authController.changePassword`.
- `GET /api/auth/certificate-types`
  - Uses `authMiddleware.protect`.
  - Calls `authController.getCertificateTypes`.
  - Used by dropdowns/forms for configured certificate types.

Connections:

- Public login/register do not depend on `app.js` protected route wrapping because this router is mounted publicly.
- Protected routes in this file apply `authMiddleware.protect` individually.

#### `src/routes/adminRoutes.js`

This is the CSO/admin router. It centralizes most CSO actions: dashboard, entities, KIAL staff, certificates, approvals, imports, exports, uploads, and audit logs.

Imports:

- `uploadMiddleware` for Excel uploads.
- `docUploadMiddleware` for document uploads.
- `importController`, `exportController`, `adminController`, `approvalController`, `globalApprovalController`.
- `restrictTo`.
- `paginationQuery`, `idParam`, `handleValidationErrors`.

Dashboard:

- `GET /api/admin/dashboard`
  - Role: `CSO`.
  - Calls `adminController.getDashboardStats`.
  - Returns total entities/staff/certificates, compliance counts, distributions, rankings, recent logs, expiring staff certificates, expiring entity-level data.

Entity management:

- `GET /api/admin/entities`
  - Role: `CSO`.
  - Uses pagination validation.
  - Calls `adminController.getAllEntities`.
- `GET /api/admin/entities/:id`
  - Role: `CSO`.
  - Validates `id`.
  - Calls `adminController.getEntity`.
- `POST /api/admin/entities`
  - Role: `CSO`.
  - Calls `adminController.upsertEntity`.
  - Creates an entity and may auto-create an ENTITY_HEAD user if ASCO email exists.
- `PUT /api/admin/entities/:id`
  - Role: `CSO`.
  - Calls `adminController.upsertEntity`.
  - Updates an entity.
- `DELETE /api/admin/entities/:id`
  - Role: `CSO`.
  - Calls `adminController.deleteEntity`.
  - Deletes entity, staff, certificates, entity certificates, and ASCO user when linked.
- `POST /api/admin/entities/:id/reset-password`
  - Role: `CSO`.
  - Calls `adminController.resetEntityPassword`.
  - Generates new ASCO/entity password and updates `User.passwordHash`.

Entity certificate management:

- `POST /api/admin/entity-certificates`
  - Role: `CSO`.
  - Calls `adminController.createEntityCertificate`.
  - Creates approved entity-level certificate directly.
- `PUT /api/admin/entity-certificates/:id`
  - Role: `CSO`.
  - Calls `adminController.updateEntityCertificate`.
- `DELETE /api/admin/entity-certificates/:id`
  - Role: `CSO`.
  - Calls `adminController.deleteEntityCertificate`.

Staff management:

- `GET /api/admin/staff`
  - Role: `CSO`.
  - Uses pagination validation.
  - Calls `adminController.getAllStaff`.
  - Currently focuses on `isKialStaff: true`.
- `GET /api/admin/staff/:id`
  - Roles: `CSO`, `ENTITY_HEAD`.
  - Calls `adminController.getStaffById`.
  - Entity head is further checked in controller to ensure the staff belongs to their entity.
- `POST /api/admin/staff`
  - Role: `CSO`.
  - Calls `adminController.createStaff`.
  - Creates approved/direct staff and optionally a STAFF user.
- `PUT /api/admin/staff/:id`
  - Role: `CSO`.
  - Calls `adminController.updateStaff`.
- `DELETE /api/admin/staff/:id`
  - Role: `CSO`.
  - Calls `adminController.deleteStaff`.
- `POST /api/admin/staff/:id/reset-password`
  - Role: `CSO`.
  - Calls `adminController.resetStaffPassword`.

Certificate type configuration:

- `GET /api/admin/certificate-types` → `adminController.getCertificateTypes`
- `POST /api/admin/certificate-types` → `adminController.createCertificateType`
- `PUT /api/admin/certificate-types/:id` → `adminController.updateCertificateType`
- `DELETE /api/admin/certificate-types/:id` → `adminController.deleteCertificateType`

Staff certificate management:

- `GET /api/admin/certificates`
  - Calls `approvalController.getAllCertificates`.
- `POST /api/admin/certificates`
  - Uses `docUpload.single("document")`.
  - Calls `approvalController.createCertificate`.
  - CSO-created certificates are approved directly.
- `PUT /api/admin/certificates/:id`
  - Uses `docUpload.single("document")`.
  - Calls `approvalController.updateCertificate`.
- `DELETE /api/admin/certificates/:id`
  - Calls `approvalController.deleteCertificate`.

Approvals:

- `GET /api/admin/approvals/pending`
  - Calls `globalApprovalController.getPendingRequests`.
- `GET /api/admin/approvals/history`
  - Calls `globalApprovalController.getRequestHistory`.
- `PUT /api/admin/approvals/:id`
  - Calls `globalApprovalController.reviewApprovalRequest`.

Imports:

- `POST /api/admin/import/entities`
  - Uses `upload.single("file")`.
  - Calls `importController.uploadEntityReport`.
- `POST /api/admin/import/kial-staff`
  - Uses `upload.single("file")`.
  - Calls `importController.uploadKialStaff`.
- `POST /api/admin/import/entity-staff/:entityCode`
  - Uses `upload.single("file")`.
  - Calls `importController.uploadEntityStaff`.

Exports:

- `GET /api/admin/export/entities`
  - Calls `exportController.exportEntities`.
- `GET /api/admin/export/staff`
  - Calls `exportController.exportStaff`.

Document upload:

- `POST /api/admin/upload/document`
  - Roles: `CSO`, `ENTITY_HEAD`.
  - Uses `docUpload.single("file")`.
  - Calls `adminController.uploadCertificateDoc`.
  - Returns a document URL that can be stored in certificate records.

Audit:

- `GET /api/admin/audit-logs`
  - Calls `adminController.getAuditLogs`.

#### `src/routes/entityRoutes.js`

This router is mounted twice in `app.js`: `/api/entities` and `/api/entity`. The frontend uses `/api/entity`.

All routes require `ENTITY_HEAD`.

Dashboard:

- `GET /api/entity/dashboard`
  - Calls `entityController.getEntityDashboard`.
  - Uses `req.user.entityId` to determine the logged-in entity.

Staff:

- `GET /api/entity/staff`
  - Calls `entityController.getMyStaff`.
- `POST /api/entity/staff`
  - Calls `entityController.upsertStaff`.
  - For new staff, creates a pending staff record and an `ApprovalRequest`.
- `PUT /api/entity/staff/:id`
  - Calls `entityController.upsertStaff`.
  - For updates, creates an `ApprovalRequest` with payload instead of updating directly.
- `DELETE /api/entity/staff/:id`
  - Calls `entityController.deleteStaff`.

Staff certificates:

- `GET /api/entity/certificates`
  - Calls `entityController.getMyCertificates`.
- `POST /api/entity/certificates`
  - Uses `docUpload.single("document")`.
  - Calls `entityController.createCertificate`.
  - Creates pending certificate and approval request.
- `PUT /api/entity/certificates/:id`
  - Uses `docUpload.single("document")`.
  - Calls `entityController.updateCertificate`.
  - Stores proposed update payload in `ApprovalRequest`.
- `DELETE /api/entity/certificates/:id`
  - Calls `entityController.deleteCertificate`.
- `POST /api/entity/certificates/renew`
  - Calls `entityController.requestCertificateRenewal`.

Entity-level certificates:

- `GET /api/entity/entity-certificates`
  - Calls `entityController.getMyEntityCertificates`.
- `POST /api/entity/entity-certificates`
  - Uses `docUpload.single("document")`.
  - Calls `entityController.createEntityCertificate`.
- `PUT /api/entity/entity-certificates/:id`
  - Uses `docUpload.single("document")`.
  - Calls `entityController.updateEntityCertificate`.
- `DELETE /api/entity/entity-certificates/:id`
  - Calls `entityController.deleteEntityCertificate`.

Exports:

- `GET /api/entity/export/staff`
  - Calls `entityController.exportStaff`.

#### `src/routes/staffRoutes.js`

This router handles individual staff self-service.

All routes require `STAFF`.

Profile:

- `GET /api/staff/profile`
  - Calls `staffController.getMyProfile`.
- `PUT /api/staff/profile`
  - Calls `staffController.updateMyProfile`.
  - Creates `ApprovalRequest` rather than directly updating staff profile fields.

Certificates:

- `GET /api/staff/certificates`
  - Calls `staffController.getMyCertificates`.
- `POST /api/staff/certificates`
  - Uses `docUpload.single("document")`.
  - Calls `staffController.createCertificate`.
  - Creates pending certificate and approval request.
- `PUT /api/staff/certificates/:id`
  - Uses `docUpload.single("document")`.
  - Calls `staffController.updateCertificate`.
  - Creates pending update approval request.
- `DELETE /api/staff/certificates/:id`
  - Calls `staffController.deleteCertificate`.

#### `src/routes/approvalRoutes.js`

This is a standalone approvals router mounted at `/api/approvals`.

All routes require `CSO`.

- `GET /api/approvals/pending`
  - Calls `globalApprovalController.getPendingRequests`.
- `GET /api/approvals/history`
  - Calls `globalApprovalController.getRequestHistory`.
- `PUT /api/approvals/:id`
  - Calls `globalApprovalController.reviewApprovalRequest`.

This overlaps with `/api/admin/approvals/*`. Both routes use the same global approval controller.

### 5.3 Controller files

#### `src/controllers/authController.js`

This controller owns public authentication and current-user related actions.

Shared setup:

- Creates a Prisma client using `DATABASE_URL`, `pg.Pool`, and `PrismaPg`.
- Uses `validationResult` for request validation errors.
- Uses `AppError` for operational errors.
- Uses `hashPassword`, `comparePassword`, `generateToken` from `authService`.

Functions:

- `register(req, res, next)`
  - Reads `email`, `password`, `role`, `fullName`.
  - Validates required fields and role.
  - Checks if a user already exists by email.
  - Hashes password with `hashPassword`.
  - Creates `User` with `email`, `passwordHash`, `role`, `fullName`.
  - Generates JWT token.
  - Creates an `AuditLog` saying the user registered.
  - Responds with user details and token.
  - Used by `POST /api/auth/register`.

- `login(req, res, next)`
  - Reads validation result from `express-validator`.
  - Requires `email` and `password`.
  - Loads user by email, including `staffProfile` and `managedEntity`.
  - Compares password with `passwordHash`.
  - Generates JWT token.
  - Creates `AuditLog` for login.
  - Responds with:
    - `token`
    - `user.id`
    - `user.email`
    - `user.role`
    - `user.fullName`
    - `entityId`, derived from either managed entity or staff profile.
  - Used by `POST /api/auth/login`.
  - The frontend depends on `entityId` for entity-head dashboard routing.

- `getMe(req, res, next)`
  - Uses `req.user.id` set by `authMiddleware.protect`.
  - Loads the current user with:
    - `managedEntity`
    - `staffProfile`
    - staff profile’s `entity`
    - staff profile’s `certificates`
  - Responds with full user data.
  - Used by `GET /api/auth/me`.

- `changePassword(req, res, next)`
  - Intended to validate current password, hash a new one, and update the user.
  - Reads `currentPassword`, `newPassword`.
  - Loads current user by `req.user.id`.
  - Attempts to compare `currentPassword` and update password.
  - Important mismatch:
    - The function references `bcrypt` directly but this file does not import `bcrypt`.
    - It checks `user.password`, but the current schema field is `passwordHash`.
    - It updates `password`, but the current schema field is `passwordHash`.
    - It writes `entityType` and `entityId` in `AuditLog`, but the current `AuditLog` model has only `action`, `userId`, `timestamp`.
  - This route is likely broken until aligned with schema.

- `getCertificateTypes(req, res, next)`
  - Reads `applicableTo` and `department` from query params.
  - Builds Prisma `where` filter:
    - If `applicableTo` is not `ALL`, includes both the requested type and `ALL`.
    - If `department` is provided and `applicableTo === "KIAL"`, includes matching department, `ALL`, or `null`.
  - Queries `ConfiguredCertificateType` ordered by name.
  - Used by frontend certificate dropdowns.

#### `src/controllers/adminController.js`

This is the largest CSO-facing controller. It handles dashboard analytics, entities, KIAL staff, passwords, certificate types, audit logs, and several legacy certificate approval methods.

Shared setup:

- Creates Prisma client.
- Imports `bcryptjs`, `AppError`, `isExpired`, `isExpiringSoon`, and `generatePassword`.

Functions:

- `getDashboardStats(req, res, next)`
  - Counts total entities, staff, and certificates.
  - Loads all approved staff certificates with staff and entity.
  - Calculates:
    - expired certificate count
    - expiring-soon certificate count
    - valid certificate count
    - list of expiring/expired staff certificates with staff/entity metadata
  - Loads all entities and checks entity-level expiry dates.
  - Builds:
    - `expirationRankingsEntities`
    - `expirationRankingsKial`
    - `entityDistribution`
    - `staffDistribution`
    - `recentActivities`
  - Counts pending approvals from `Certificate.status === "PENDING"`.
  - Returns one dashboard payload used by CSO dashboard and overview pages.
  - Risk: entity expiry checks reference `securityClearanceTo` / `securityProgramTo`, but schema uses `securityClearanceValidTo` / `securityProgramValidTo`.

- `getAllEntities(req, res, next)`
  - Reads pagination query (`page`, `limit`).
  - Counts total entities.
  - Loads entities with `ascoUser` and `staffMembers.certificates`.
  - Computes compliance per entity:
    - entity-level date expiry
    - staff certificate expiry
    - `overallStatus`: `RED`, `AMBER`, or `GREEN`.
  - Responds with data and pagination metadata.
  - Used by CSO entity list.
  - Risk: uses old entity field names for security clearance/program expiry in parts of the computation.

- `getAllStaff(req, res, next)`
  - Reads `entityId` and `search` query params.
  - Paginates.
  - Starts with `where = { isKialStaff: true }`, meaning this endpoint currently focuses on KIAL internal staff.
  - Optionally filters by `entityId`.
  - Search matches `fullName`, `empCode`, or `aadhaarNumber`.
  - Loads staff with `entity`, `certificates`, and `user`.
  - Returns staff and pagination.

- `getStaffById(req, res, next)`
  - Parses `staffId` from route param.
  - Loads staff with `entity`, `certificates`, and `user`.
  - If no staff, throws 404.
  - If requester is `ENTITY_HEAD`, verifies `staff.entityId === req.user.entityId`.
  - Returns staff record.

- `getEntity(req, res, next)`
  - Loads a single entity by ID.
  - Includes:
    - `ascoUser`
    - entity certificates ordered by `validTo`
    - staff members with certificates and user, ordered by name
  - Returns complete entity detail view.

- `createEntityCertificate(req, res, next)`
  - Reads `entityId`, `type`, `validFrom`, `validTo`, `docUrl`.
  - Creates `EntityCertificate` directly with status `APPROVED`.
  - Creates audit log.
  - Used for CSO direct management of entity-level certificates.

- `upsertEntity(req, res, next)`
  - Reads `id` from body and treats presence of `id` as update mode.
  - On update:
    - Updates `Entity` with submitted data.
  - On create:
    - If `ascoEmail` exists and no password is provided:
      - Generates plaintext password.
      - Hashes password.
      - Upserts a `User` with role `ENTITY_HEAD`.
      - Stores `ascoUserId` on entity.
      - Stores plaintext password on `Entity.password` for CSO reference.
    - Creates entity.
  - Writes audit log for create/update.
  - Returns created/updated entity.

- `resetEntityPassword(req, res, next)`
  - Loads entity by ID with `ascoUser`.
  - Generates new plaintext password.
  - Hashes it.
  - Updates `Entity.password`.
  - If `ascoUserId` exists, updates the linked `User.passwordHash`.
  - Responds with the plaintext password for CSO display.

- `deleteEntity(req, res, next)`
  - Loads entity and staff members.
  - Deletes certificates for every staff member.
  - Deletes staff under the entity.
  - Deletes entity-level certificates.
  - Captures `ascoUserId`, deletes the entity, then attempts to delete linked ASCO user.
  - Creates audit log.
  - Returns success.

- `deleteStaff(req, res, next)`
  - Loads staff by ID.
  - Deletes certificates belonging to the staff.
  - Deletes staff record.
  - Writes audit log.
  - Used by CSO direct staff deletion.
  - Does not explicitly delete linked `User` here.

- `getPendingApprovals(req, res, next)`
  - Legacy method that queries `Certificate` rows where `status === "PENDING"`.
  - Includes staff and entity.
  - This is separate from the newer `ApprovalRequest` workflow.
  - This handler is defined in `adminController.js` but current admin approval routes call `globalApprovalController.getPendingRequests` instead.

- `approveCertificate(req, res, next)`
  - Legacy certificate approval method.
  - Reads certificate ID and `status` (`APPROVED` / `REJECTED`).
  - Loads certificate with staff/entity/ASCO.
  - If approved, applies proposed renewal fields (`proposedValidTo`, `proposedDocUrl`) to actual fields and clears proposed fields.
  - Updates certificate status.
  - Creates audit log.
  - Sends approval notification to entity ASCO email if present.
  - Separate from `globalApprovalController.reviewApprovalRequest`.
  - This handler is also not the current `/api/admin/approvals/:id` handler; the route is wired to `globalApprovalController.reviewApprovalRequest`.

- `resetStaffPassword(req, res, next)`
  - Loads staff with linked `user`.
  - Generates new plaintext password.
  - Updates `Staff.password`.
  - If linked `User` exists, hashes password and updates `User.passwordHash`.
  - Writes audit log.
  - Responds with plaintext password for CSO display.

- `createStaff(req, res, next)`
  - Creates a KIAL/internal or optionally entity-linked staff member directly by CSO.
  - Reads profile fields, entity link, KIAL flag, and email.
  - Requires `fullName`.
  - Generates plaintext password.
  - If email is valid, creates/upserts `User` with role `STAFF` and hashed password.
  - Creates `Staff` with supplied fields, `zones`, generated password, optional entity, optional user.
  - Includes entity/certificates/user in response.
  - Writes audit log.

- `updateStaff(req, res, next)`
  - Loads existing staff with user.
  - Builds partial `updateData` only for fields present in request body.
  - Handles `email` specially because email belongs to `User`, not `Staff`:
    - If user exists, updates `User.email` and full name.
    - If no user exists and email is valid, creates/upserts a STAFF user and links it.
  - Updates staff.
  - Writes audit log.

- `updateEntityCertificate(req, res, next)`
  - Updates entity certificate fields directly by CSO.
  - Allows partial updates for `type`, `validFrom`, `validTo`, `docUrl`, and `status`.
  - Includes entity in response.
  - Writes audit log.

- `deleteEntityCertificate(req, res, next)`
  - Loads entity certificate by ID.
  - Deletes it.
  - Writes audit log.
  - Does not delete a local file here; document cleanup is handled in other certificate controllers.

- `uploadCertificateDoc(req, res, next)`
  - Requires `req.file`.
  - Converts multer filename to `/uploads/documents/<filename>`.
  - Returns `{ url: fileUrl }`.
  - Used by frontend when it uploads a file first and stores URL later.

- `getCertificateTypes(req, res, next)`
  - Same filtering idea as `authController.getCertificateTypes`.
  - Queries `ConfiguredCertificateType`.

- `createCertificateType(req, res, next)`
  - Requires `name`.
  - Creates `ConfiguredCertificateType` with `applicableTo`, `description`, and optional KIAL department.
  - Writes audit log.
  - Converts Prisma duplicate error `P2002` into user-facing duplicate-name error.

- `updateCertificateType(req, res, next)`
  - Updates name/applicability/description/department.
  - If applicability is not KIAL, department is cleared.
  - Writes audit log.
  - Handles duplicate-name error.

- `deleteCertificateType(req, res, next)`
  - Loads type by ID.
  - Deletes it if present.
  - Writes audit log.

- `getAuditLogs(req, res, next)`
  - Reads `limit` and `skip`.
  - Loads `AuditLog` records newest first.
  - Includes selected user fields.
  - Returns `logs` and `total`.

#### `src/controllers/entityController.js`

This controller handles the entity-head portal. Every operation is scoped to `req.user.entityId`.

Shared setup:

- Prisma client.
- `bcryptjs` for generated staff user passwords.
- `xlsx` for Excel export.
- `AppError`, date helpers, password generator, approval helper, file deletion helper.

Functions:

- `getEntityDashboard(req, res, next)`
  - Reads `entityId` from logged-in user.
  - Loads entity with:
    - entity-level certificates
    - staff members and their certificates
    - ASCO user
  - Computes separate compliance buckets:
    - `staffCompliance`
    - `entityCompliance`
  - Tracks pending, expired, expiring soon, and valid certificates.
  - Builds `expiringStaffCertificates` and `expiringEntityCertificates`.
  - Sorts expiring items by nearest expiry date.
  - Returns dashboard data for entity UI.

- `getMyStaff(req, res, next)`
  - Requires `entityId`.
  - Loads all staff where `entityId` matches the logged-in entity.
  - Includes certificates and linked user.
  - Orders by `fullName`.

- `upsertStaff(req, res, next)`
  - Handles both entity-created staff and entity-updated staff.
  - Forces `data.entityId = req.user.entityId` so the entity head cannot submit staff for another entity.
  - Update mode:
    - Loads existing staff.
    - Verifies ownership.
    - Calls `checkPendingApproval(prisma, "Staff", existing.id)`.
    - Creates `ApprovalRequest` with:
      - `entityType: "Staff"`
      - `action: "UPDATE"`
      - `payload: data`
      - `requestedBy: req.user.id`
    - Marks the staff record status as `PENDING`.
  - Create mode:
    - Generates password and stores it in staff data.
    - If `email` exists, creates/upserts a STAFF user with hashed password.
    - Prevents attaching an email already linked to an existing staff profile.
    - Creates staff record with status `PENDING`.
    - Creates `ApprovalRequest` with action `CREATE`.
  - Responds that request was submitted for CSO approval.

- `getMyCertificates(req, res, next)`
  - Loads all `Certificate` records whose `staff.entityId` matches the entity.
  - Includes staff and entity.
  - Ordered by newest ID first.

- `getMyEntityCertificates(req, res, next)`
  - Loads `EntityCertificate` records for logged-in entity.
  - Includes entity.
  - Ordered by newest ID first.

- `createCertificate(req, res, next)`
  - Creates a staff certificate request for one of the entity’s staff.
  - Verifies submitted `staffId` belongs to entity.
  - Determines document URL from uploaded `req.file` or string `docUrl`.
  - Creates `Certificate` with status `PENDING`.
  - Creates `ApprovalRequest` for `Certificate CREATE`.
  - Writes audit log.

- `updateCertificate(req, res, next)`
  - Loads existing certificate with staff.
  - Verifies certificate belongs to staff under this entity.
  - Calls `checkPendingApproval`.
  - If a new file is uploaded, deletes the old uploaded file and stores the new file URL.
  - Sets certificate status to `PENDING`.
  - Creates `ApprovalRequest` for `Certificate UPDATE` with payload containing proposed type, department, validity dates, and doc URL.
  - Writes audit log.

- `deleteCertificate(req, res, next)`
  - Verifies certificate belongs to entity-owned staff.
  - Deletes related approval requests for that certificate.
  - Deletes the local document file via `deleteUploadedFile`.
  - Deletes the certificate directly.
  - Writes audit log.
  - This delete is immediate, not an approval request.

- `requestCertificateRenewal(req, res, next)`
  - Reads `certificateId`, `proposedValidTo`, `proposedDocUrl`.
  - Loads certificate with staff.
  - Verifies staff belongs to logged-in entity.
  - Calls `checkPendingApproval`.
  - Updates certificate with `proposedValidTo`, `proposedDocUrl`, and `status: "PENDING"`.
  - Responds that renewal request was submitted.
  - This is a legacy/proposed-field renewal path alongside the newer `ApprovalRequest.payload` update path.

- `deleteStaff(req, res, next)`
  - Loads staff by ID.
  - Verifies staff belongs to logged-in entity.
  - Deletes approval requests for the staff’s certificates.
  - Deletes approval requests for the staff record itself.
  - Deletes all certificates for staff.
  - If staff is linked to user:
    - Unlinks `userId`.
    - Attempts to delete linked `User`.
  - Deletes staff.
  - Responds success.

- `formatDateForExcel(date)`
  - Internal helper.
  - Converts a date to `dd/mm/yyyy` in Indian locale.
  - Used by `exportStaff`.

- `findCertByType(certificates, type)`
  - Internal helper.
  - Finds the approved certificate of a specific type for a staff member.
  - Used when exporting common columns like AEP, AVSEC, PCC, Medical.

- `exportStaff(req, res, next)`
  - Exports only staff belonging to logged-in entity.
  - Supports filters:
    - `department`
    - `status`
    - `certificateStatus`
    - `searchTerm`
    - `role`
    - `zone`
  - Loads staff with entity and certificates.
  - Applies certificate-status filtering in memory because it depends on computed expiry categories.
  - Builds Excel rows including profile fields, certificate validity fields, zone list, and counts.
  - Creates workbook using `xlsx`.
  - Sends `.xlsx` buffer with download headers.

- `createEntityCertificate(req, res, next)`
  - Reads `type`, `validFrom`, `validTo`, `customType`, and optional body `docUrl`.
  - Uses uploaded document if present.
  - Handles `type === "Other"` by using `customType`.
  - Creates `EntityCertificate` with status `PENDING`.
  - Creates `ApprovalRequest` for `EntityCertificate CREATE`, with payload.
  - Writes audit log.

- `updateEntityCertificate(req, res, next)`
  - Reads `id`, certificate fields, `customType`, `isRenewal`, and optional body doc URL.
  - Builds `updateData`.
  - Loads certificate belonging to logged-in entity.
  - Calls `checkPendingApproval`.
  - Marks certificate `PENDING`.
  - Creates `ApprovalRequest` for `EntityCertificate UPDATE` with payload and renewal flag.
  - Writes audit log.
  - Risk: current code tries to reference `certificate` before it is declared in the `req.file` branch.

- `deleteEntityCertificate(req, res, next)`
  - Loads entity certificate scoped to logged-in entity.
  - Deletes related approval requests.
  - Deletes local document file.
  - Deletes entity certificate immediately.
  - Writes audit log.

#### `src/controllers/staffController.js`

This controller handles logged-in staff self-service.

Shared setup:

- Prisma client.
- `AppError`, date helpers, approval helper, file deletion helper.

Functions:

- `getMyProfile(req, res, next)`
  - Reads logged-in `userId`.
  - Loads staff by `userId`.
  - Includes entity, certificates, and user.
  - Adds computed booleans to each certificate:
    - `isExpired`
    - `isExpiringSoon`
  - Returns the staff profile.

- `updateMyProfile(req, res, next)`
  - Reads editable fields: `fullName`, `designation`, `aadhaarNumber`, `department`.
  - Loads staff by logged-in `userId`.
  - Calls `checkPendingApproval(prisma, "Staff", staff.id)`.
  - Creates `ApprovalRequest` for `Staff UPDATE` with proposed payload.
  - Marks staff status as `PENDING`.
  - Returns message that update was submitted for CSO approval.

- `getMyCertificates(req, res, next)`
  - Loads staff profile by `userId`.
  - Loads certificates for that staff.
  - Includes staff and entity context.
  - Orders by `validTo`.
  - Adds `isExpired` and `isExpiringSoon`.

- `createCertificate(req, res, next)`
  - Determines document URL from uploaded file or string `docUrl`.
  - Loads staff profile by logged-in user.
  - Creates `Certificate` with status `PENDING`.
  - Creates `ApprovalRequest` for `Certificate CREATE`.
  - Writes audit log.
  - Returns certificate and approval message.

- `updateCertificate(req, res, next)`
  - Loads staff profile.
  - Loads existing certificate.
  - Ensures certificate belongs to logged-in staff.
  - Calls `checkPendingApproval`.
  - If a new file was uploaded, deletes previous file and uses the new URL.
  - Sets existing certificate status to `PENDING`.
  - Creates `ApprovalRequest` for `Certificate UPDATE` with proposed fields.
  - Writes audit log.

- `deleteCertificate(req, res, next)`
  - Loads staff profile.
  - Loads certificate by ID.
  - Ensures certificate belongs to logged-in staff.
  - Deletes related approval requests.
  - Deletes uploaded file.
  - Deletes certificate directly.
  - Writes audit log.

#### `src/controllers/approvalController.js`

This controller provides CSO direct certificate management and a legacy certificate approval flow. It works directly on `Certificate` rows rather than the generic `ApprovalRequest` model.

Functions:

- `approveCertificate(req, res, next)`
  - Reads certificate ID and desired status (`APPROVED` or `REJECTED`).
  - Loads certificate with staff, entity, and ASCO user.
  - Requires the certificate to currently be `PENDING`.
  - On approval:
    - Moves `proposedValidTo` to `validTo`.
    - Sets `validFrom` to current date for renewal if proposed validity exists.
    - Moves `proposedDocUrl` to `docUrl`.
    - Clears proposed fields.
  - On rejection:
    - Clears proposed fields.
  - Updates certificate.
  - Creates audit log.
  - Sends approval notification email to ASCO if available.

- `getPendingApprovals(req, res, next)`
  - Queries pending `Certificate` records.
  - Includes staff and entity.
  - Returns count and data.

- `getApprovalHistory(req, res, next)`
  - Reads optional `status` and `limit`.
  - Returns approved/rejected `Certificate` records with staff/entity data.
  - This is history based on certificate row status, not `ApprovalRequest` history.

- `getAllCertificates(req, res, next)`
  - Returns all staff certificates.
  - Includes staff and entity.
  - Used by CSO certificate list.

- `createCertificate(req, res, next)`
  - CSO direct create.
  - Reads `staffId`, `type`, `validFrom`, `validTo`, `docUrl`.
  - Uses uploaded `req.file` if present.
  - Creates certificate with `APPROVED` status.
  - Includes staff/entity in response.

- `updateCertificate(req, res, next)`
  - CSO direct update.
  - Reads certificate fields and optional status.
  - If file uploaded, loads existing certificate and deletes old document.
  - Updates certificate with provided fields.
  - Includes staff/entity in response.

- `deleteCertificate(req, res, next)`
  - Loads certificate to get `docUrl`.
  - Deletes certificate.
  - Deletes local uploaded document if present.

#### `src/controllers/globalApprovalController.js`

This is the main generic approval engine for entity-head and staff requests.

Functions:

- `reviewApprovalRequest(req, res, next)`
  - Reads approval request ID and desired `status`.
  - Valid statuses: `APPROVED`, `REJECTED`.
  - Loads `ApprovalRequest` with requester.
  - Rejects already-reviewed requests.
  - Runs a Prisma transaction:
    - Updates `ApprovalRequest.status` and `reviewedBy`.
    - If approved:
      - Computes model delegate name from `entityType` (`Staff` → `staff`, `Certificate` → `certificate`, `EntityCertificate` → `entityCertificate`; `Entity` would map to `entity` if a matching request is created consistently).
      - For `CREATE`, marks the already-created pending record as `APPROVED`.
      - For `UPDATE`, parses/copies `payload`, removes non-database keys like `isRenewal` and `status`, converts date strings to `Date`, sets status to `APPROVED`, handles staff email updates separately on `User`, and updates the target record.
      - For `DELETE`, deletes the target record.
    - If rejected and action was `CREATE`, deletes the pending target record.
    - Creates audit log.
  - Returns approval/rejection success message.
  - This function is called from both `/api/admin/approvals/:id` and `/api/approvals/:id`.

- `getPendingRequests(req, res, next)`
  - Loads pending `ApprovalRequest` records with requester info.
  - Enriches each request with `currentData` by dynamically querying the model:
    - `Certificate` includes staff/entity.
    - `Staff` includes entity and user email.
    - `EntityCertificate` includes entity.
  - Filters out orphaned requests where target record no longer exists.
  - Deletes orphaned approval requests from DB.
  - Returns live pending requests.

- `getRequestHistory(req, res, next)`
  - Loads approved/rejected `ApprovalRequest` records.
  - Includes requester and reviewer names/roles.
  - Orders by latest update.
  - Takes 100 most recent.

#### `src/controllers/importController.js`

This controller receives uploaded Excel files and delegates parsing to `excelService`.

Functions:

- `uploadEntityReport(req, res)`
  - Requires an uploaded file.
  - Calls `excelService.parseEntityFile(req.file.path)`.
  - Deletes temporary uploaded Excel file after parsing.
  - Returns:
    - `successCount`
    - `errorCount`
    - `errors`
  - Used by `POST /api/admin/import/entities`.

- `uploadKialStaff(req, res)`
  - Requires uploaded Excel file.
  - Calls `excelService.parseKialStaffFile(req.file.path)`.
  - Deletes temp file after parsing.
  - Returns import counts, errors, and `importedRows`.
  - Used by `POST /api/admin/import/kial-staff`.

- `uploadEntityStaff(req, res)`
  - Requires uploaded Excel file.
  - Reads `entityCode` from route params.
  - Validates entity code.
  - Looks up `Entity` by `externalEntityCode`.
  - If entity not found, returns 404 with a user-friendly message.
  - Calls `excelService.parseEntityStaffFile(req.file.path, entity.id)`.
  - Deletes temp file.
  - Returns import counts, errors, and imported rows.

#### `src/controllers/exportController.js`

This controller creates Excel downloads for CSO.

Internal helpers:

- `formatDateForExcel(date)`
  - Formats dates as `dd/mm/yyyy`.
- `findCertByType(certificates, type)`
  - Finds approved certificate of a given type.

Functions:

- `exportEntities(req, res, next)`
  - Reads filters: `category`, `status`, `compliance`, `searchTerm`.
  - Builds Prisma `where` for search/category/status.
  - Loads entities with staff members and ASCO user.
  - Applies compliance filter in memory:
    - checks contract/security/program expiry dates.
  - Builds rows with entity code, name, category, compliance statuses/dates, ASCO details, KIAL PoC, and staff count.
  - Creates workbook and worksheet using `xlsx`.
  - Auto-sizes columns.
  - Sends `.xlsx` as `KIAL_Entities_<date>.xlsx`.

- `exportStaff(req, res, next)`
  - Reads filters: `entity`, `department`, `status`, `certificateStatus`, `searchTerm`, `role`, `zone`.
  - Builds Prisma `where`.
  - Supports entity filter for KIAL internal staff or external entity name.
  - Loads staff with entity and certificates.
  - Applies certificate status filter in memory.
  - Builds rows with identity fields, entity/type, department, employee code, Aadhaar, AEP, certificate dates, phone, terminals, airports, zones, certificate counts.
  - Sends `.xlsx` as `KIAL_Staff_<date>.xlsx`.

### 5.4 Middleware files

#### `src/middleware/authMiddleware.js`

Exports:

- `protect(req, res, next)`

Behavior:

- Reads JWT from `Authorization: Bearer <token>`.
- Throws 401 if token missing.
- Verifies token with `JWT_SECRET` or development fallback.
- Loads user by decoded `userId`.
- Includes:
  - `staffProfile`
  - `managedEntity`
- Throws 401 if user no longer exists.
- Sets `req.user`:
  - `id`
  - `email`
  - `role`
  - `fullName`
  - `entityId`, derived from `managedEntity.id` or `staffProfile.entityId`
- Handles invalid/expired token with user-friendly `AppError`.

Connections:

- Used in `app.js` to protect `/api/admin`, `/api/entity`, `/api/entities`, `/api/staff`, `/api/approvals`.
- Used directly inside `authRoutes.js` for `/me`, `/change-password`, `/certificate-types`.

#### `src/middleware/roleMiddleware.js`

Exports:

- `restrictTo(...roles)`

Behavior:

- Returns Express middleware.
- Requires `req.user` to exist.
- Checks if `req.user.role` is in allowed roles.
- Throws 401 if user missing, 403 if role not permitted.

Connections:

- Used in every route file after authentication.
- Assumes `authMiddleware.protect` has already populated `req.user`.

#### `src/middleware/errorMiddleware.js`

Exports:

- `errorMiddleware(err, req, res, next)`

Behavior:

- Ensures `err.statusCode` and `err.status`.
- In development:
  - returns status, full error object, message, and stack.
- In production:
  - if `err.isOperational`, returns status and message.
  - otherwise logs unknown error and returns generic 500 message.

Connections:

- Mounted last in `src/app.js`.
- `AppError` instances are treated as operational errors.

#### `src/middleware/validationMiddleware.js`

Exports:

- `handleValidationErrors(req, res, next)`
  - Reads `validationResult(req)`.
  - If errors exist, returns 400 with normalized `{ field, message }` list.
  - Otherwise calls `next()`.
- `idParam`
  - Validates route param `id` is an integer.
- `paginationQuery`
  - Validates optional `page` is >= 1.
  - Validates optional `limit` is between 1 and 100.
- `entityValidation`
  - Legacy/entity validation requiring name/category/contact fields.
  - Some field names do not match the current schema exactly.
- `staffValidation`
  - Validates full name, entity ID, Aadhaar, mobile.
- `certificateValidation`
  - Legacy validation for staff certificate fields.
  - Uses older type names like `AVSEC Training`, `Police Clearance`.
- `approvalValidation`
  - Validates approval action payload.

Connections:

- `paginationQuery`, `idParam`, and `handleValidationErrors` are used in `adminRoutes.js`.
- The other validation arrays are available but not heavily used in the current route files.

#### `src/middleware/uploadMiddleware.js`

Exports:

- Configured `multer` middleware named `upload`.

Behavior:

- Ensures root `uploads/` directory exists.
- Uses disk storage:
  - destination: `uploads/`
  - filename: `<timestamp>-<originalname>`
- `fileFilter(req, file, cb)`
  - Accepts Excel MIME types:
    - `.xls`
    - `.xlsx`
    - common Excel MIME variants
  - Rejects non-Excel files.
- Limits upload size to 5 MB.

Connections:

- Used in `adminRoutes.js` for Excel import endpoints.
- Uploaded files are temporary and normally deleted by `importController`.

#### `src/middleware/docUploadMiddleware.js`

Exports:

- Configured `multer` middleware named `docUpload`.

Behavior:

- Ensures `uploads/documents/` exists.
- Uses disk storage:
  - destination: `uploads/documents/`
  - filename: `<timestamp>-<random6><extension>`
- `fileFilter(req, file, cb)`
  - Accepts:
    - PDF
    - JPEG
    - PNG
    - WebP
    - DOC
    - DOCX
  - Rejects other file types.
- Limits file size to 10 MB.

Connections:

- Used for certificate/document upload routes.
- Stored paths become `docUrl` values like `/uploads/documents/file.pdf`.

### 5.5 Service files

#### `src/services/authService.js`

Exports:

- `hashPassword(password)`
  - Uses `bcrypt.hash(password, 12)`.
  - Used for registration, seeds, imports, generated account passwords.
- `comparePassword(password, hash)`
  - Uses `bcrypt.compare`.
  - Used during login.
- `generateToken(userId, role)`
  - Signs JWT payload `{ userId, role }`.
  - Uses `JWT_SECRET` or fallback development secret.
  - Expiry from `JWT_EXPIRES_IN` or default `7d`.
- `verifyToken(token)`
  - Verifies token with same secret.

Connections:

- `authController` uses hash/compare/token generation.
- `seed.js` and `excelService` use password hashing.

#### `src/services/emailService.js`

Imports:

- `transporter` from `src/config/mailer.js`.
- `format`, `differenceInDays` from `date-fns`.

Functions:

- `getUrgencyStyle(urgency)`
  - Maps `URGENT`, `WARNING`, `NOTICE`, default info to color, emoji, and label.
  - Used by email template builders.

- `sendExpiryAlert(entity, expiringItems)`
  - Sends expiry reminder to an entity ASCO email.
  - Skips if `entity.ascoEmail` is missing.
  - Splits items into urgent/warning/notice groups.
  - Builds subject prefix based on highest urgency.
  - Builds both plaintext and HTML email.
  - Each item contains category, type, staff/entity name, validTo, urgency.
  - Uses `transporter.sendMail`.
  - Throws on send failure so cron can count failed email.

- `sendStaffExpiryAlert(staffName, email, expiringItems)`
  - Same concept as `sendExpiryAlert`, but addressed directly to an individual staff member.
  - Used mostly for KIAL staff with login/email.
  - Builds plaintext and HTML messages listing certificate expiry items.

- `sendApprovalNotification(email, staffName, certificateType, status)`
  - Sends approved/rejected notification email.
  - Uses green approved or red rejected styling.
  - Called by legacy certificate approval paths.
  - Catches send errors and logs them rather than throwing.

Exports:

- `sendExpiryAlert`
- `sendStaffExpiryAlert`
- `sendApprovalNotification`

#### `src/services/cronService.js`

Purpose:

- Finds certificates expiring within configured thresholds and sends reminder emails.

Constants:

- `EXPIRY_THRESHOLDS`
  - `URGENT: 7`
  - `WARNING: 14`
  - `NOTICE: 30`

Functions:

- `isExpiringWithinDays(date, days)`
  - Returns true if date is between now and `now + days`.
- `getUrgencyLevel(validTo)`
  - Returns `URGENT`, `WARNING`, `NOTICE`, or `null` based on date.
- `getExpiringStaffCertificates(thirtyDaysFromNow)`
  - Queries approved staff certificates where `validTo` is between now and 30 days from now.
  - Includes staff, staff user, entity, and entity ASCO user.
- `getExpiringEntityCertificates(thirtyDaysFromNow)`
  - Queries approved entity certificates expiring within 30 days.
  - Includes entity and ASCO user.
- `checkExpiringCertificates()`
  - Main job.
  - Builds:
    - `staffEmailMap` for individual KIAL staff emails.
    - `entityEmailMap` for external entity ASCO emails and fallback admin email.
  - Processes staff certificates:
    - KIAL staff → staff email if present.
    - KIAL staff without email → admin fallback.
    - Entity staff → entity ASCO email.
  - Processes entity certificates:
    - Entity certificate → entity ASCO email.
  - Sorts items by urgency.
  - Sends emails through `emailService`.
  - Logs count of sent/failed emails and flagged items.
- `startCronJobs()`
  - Schedules `checkExpiringCertificates` every day at 9 AM.
  - Logs configured thresholds.

Exports:

- `startCronJobs`
- `checkExpiringCertificates`
- `EXPIRY_THRESHOLDS`

Connections:

- `server.js` calls `startCronJobs`.
- Test scripts call `checkExpiringCertificates` directly.

#### `src/services/excelService.js`

This service parses Excel imports and writes entities, staff, users, and certificates.

Shared setup:

- `xlsx` for reading workbook.
- Prisma client.
- `hashPassword` from `authService`.
- `generatePassword` from `passwordGenerator`.

Internal helper:

- `parseExcelDate(value)`
  - Handles:
    - `Date` objects.
    - Excel serial numbers.
    - Strings in `DD-MM-YYYY`, `DD/MM/YYYY`, or `DD.MM.YYYY`.
  - Converts 2-digit year to 20xx.
  - Returns `null` and logs warning if parsing fails.

Exports:

- `parseEntityFile(filePath)`
  - Reads first sheet.
  - Converts sheet to JSON with empty cells as empty strings.
  - Detects merged header pattern where xlsx generates `__EMPTY` columns.
  - If merged headers detected:
    - Uses first data row as column map.
    - Remaps subsequent rows to proper header names.
  - Iterates rows:
    - Skips rows without `Name of Entity` or `Entity Name`.
    - Extracts category, ASCO details, entity code.
    - If ASCO email exists:
      - Generates password.
      - Hashes password.
      - Upserts `User` with role `ENTITY_HEAD`.
    - Builds `entityData`:
      - entity identity
      - compliance statuses and expiry dates
      - QCP details
      - contract dates
      - ASCO details/training dates
      - KIAL PoC details
      - plaintext password for CSO reference
    - Safely links `ascoUserId` only if that user is not already linked to another entity.
    - Upserts by `externalEntityCode` when present.
    - Creates a new entity when no code is available.
    - Tracks success/errors.
  - Returns `{ success, errors }`.

- `parseKialStaffFile(filePath)`
  - Reads first sheet.
  - Detects and remaps merged headers.
  - Builds dynamic zone column map using first row, including `__EMPTY_14` through `__EMPTY_50`.
  - Skips first row because it contains zone header labels.
  - For each staff row:
    - Extracts name, emp code, designation, email, Aadhaar, AEP number, phone, department.
    - Skips junk rows like `add+ option`, `scroll option`, `other avsec functionaltrainings`.
    - Skips rows missing both emp code and designation.
    - Parses AVSEC, PCC, AEP, and Medical date fields.
    - Collects zones where cell value is `yes`.
    - Generates or preserves staff password.
    - If email exists:
      - Hashes final password.
      - Upserts STAFF `User`.
    - Upserts staff by `empCode`.
    - On re-import with emp code, deletes old approved certificates for that staff.
    - Recreates certificate records for AVSEC_BASIC, PCC, AEP, MEDICAL if relevant dates exist.
    - Tracks imported rows and errors.
  - Returns `{ success, errors, importedRows }`.

- `parseEntityStaffFile(filePath, entityId)`
  - Reads first sheet.
  - Builds dynamic zone column map from the first row.
  - Verifies target entity exists.
  - Skips first row as zone headers.
  - Iterates staff rows:
    - Extracts staff identity/contact fields.
    - Generates or preserves password.
    - Creates/upserts user when email exists.
    - Creates or updates staff attached to the supplied `entityId`.
    - Creates certificate rows for imported certificate date fields.
    - Tracks success, errors, imported rows.
  - Returns import summary.

Connections:

- Called only by `importController`.
- Writes directly to `User`, `Entity`, `Staff`, and `Certificate`.

### 5.6 Utility files

#### `src/utils/AppError.js`

Defines class:

- `AppError extends Error`
  - Constructor takes `message` and `statusCode`.
  - Sets:
    - `statusCode`
    - `status` (`fail` for 4xx, `error` for 5xx)
    - `isOperational = true`
  - Captures stack trace.

Connections:

- Used by controllers and middleware for expected user-facing errors.
- `errorMiddleware` treats `isOperational` errors differently in production.

#### `src/utils/dateHelpers.js`

Functions:

- `excelDateToJSDate(serial)`
  - Converts Excel serial date into JavaScript `Date`.
- `parseExcelDate(value)`
  - Accepts Date object, Excel serial number, or string.
  - Attempts `dd-MM-yyyy`, `dd/MM/yyyy`, `MM-dd-yyyy`, then native `Date`.
  - Returns `null` for invalid values.
- `isExpiringSoon(date, daysThreshold = 30)`
  - True if date is between now and now + threshold.
- `isExpired(date)`
  - True if date is before current time.

Connections:

- Used by dashboards, exports, staff profile/certificates, admin entity compliance.

#### `src/utils/databaseHelpers.js`

This is a helper/legacy utility file. It creates its own Prisma client.

Functions:

- `checkDuplicates(staffData)`
  - Iterates proposed staff data.
  - Checks existing `Staff.aadhaarNumber`, `Staff.empCode`, and `User.email`.
  - Returns object with duplicate Aadhaar, empCode, and email lists.
- `batchCreateCertificates(certificatesData)`
  - Creates certificates with `createMany`.
  - Uses `skipDuplicates`.
- `batchDeleteCertificates(staffIds)`
  - Deletes certificates where `staffId` is in the supplied list.
- `getComplianceSummary()`
  - Counts entities, staff, certificates, pending certificates, approved certificates in parallel.
- `exportEntitiesToExcel()`
  - Loads entities with ASCO user and staff/certificates.
  - Maps them to export row objects.
  - Important: this function references older fields like `contactPerson`, `contactEmail`, `securityClearanceFrom`, `workArea`, etc.
- `exportStaffToExcel(entityId = null)`
  - Loads staff optionally filtered by entity.
  - Maps staff and certificate data to export row objects.
  - Important: also references older fields like `dateOfBirth`, `mobile`, `workArea`, `zoneLocation`, and older certificate type strings.

Connections:

- These helpers are not part of the main current import/export controllers.
- Treat this file as legacy unless schema fields are aligned.

#### `src/utils/passwordGenerator.js`

Data:

- `adjectives` array.
- `nouns` array.

Function:

- `generatePassword()`
  - Randomly selects one adjective.
  - Randomly selects one noun.
  - Generates a three-digit number.
  - Returns format: `adjective-noun-123`.

Connections:

- Used by admin staff/entity creation, import service, password reset scripts, and entity password migration.

#### `src/utils/approvalHelpers.js`

Function:

- `checkPendingApproval(prisma, entityType, entityId)`
  - Queries `ApprovalRequest` for same `entityType`, same `entityId`, and `status: "PENDING"`.
  - If one exists, throws `AppError`.

Connections:

- Used before creating update requests so users cannot stack multiple pending changes for the same record.
- Called by entity and staff controllers.

#### `src/utils/fileHelper.js`

Function:

- `deleteUploadedFile(docUrl)`
  - No-ops if `docUrl` missing.
  - Skips external `http` / `https` URLs.
  - Converts leading `/uploads/...` URL to relative file path.
  - Resolves path relative to backend root.
  - Safety guard: only deletes files inside backend `uploads`.
  - Deletes asynchronously with `fs.unlink`.
  - Ignores missing files (`ENOENT`), logs other errors.

Connections:

- Used when replacing or deleting certificate documents.

### 5.7 Config files

#### `src/config/mailer.js`

This file creates and exports the email transporter.

Behavior:

- Imports `nodemailer`.
- If `SMTP_USER` and `SMTP_PASS` exist:
  - Creates SMTP transport with:
    - `SMTP_HOST` or `smtp.gmail.com`
    - `SMTP_PORT` or `587`
    - `secure: false`
    - auth user/pass
  - Calls `transporter.verify` and logs whether email server is ready.
- If SMTP env vars are missing:
  - Creates a mock transporter.
  - `sendMail` logs recipient and subject.
  - Useful for development and cron testing without real SMTP.
- If nodemailer initialization fails:
  - Falls back to a mock transporter.

Connections:

- Used by `emailService`.

#### `src/config/constants.js`

Exports static constants:

- `ROLES`
  - `CSO`
  - `ENTITY_HEAD`
  - `STAFF`
- `AVSEC_COURSES`
  - Course labels such as AvSec Basic, Basic Refresher, ILHBS, Screeners, Supervisor, Cargo, Crisis Management, Instructor, Auditor, ICAO, DGR, Other.
- `CERTIFICATE_TYPES`
  - General labels for AVSEC Basic/Awareness, PCC, Medical Fitness, AEP.

Connections:

- This file is a central place for labels/constants, though much of the current UI also uses DB-backed `ConfiguredCertificateType`.

### 5.8 Prisma files

#### `prisma/schema.prisma`

Main database schema.

Generator/datasource:

- Prisma client generator.
- PostgreSQL datasource; URL comes from Prisma config/env.

Enums:

- `Role`
  - `CSO`
  - `ENTITY_HEAD`
  - `STAFF`
- `ApprovalStatus`
  - `PENDING`
  - `APPROVED`
  - `REJECTED`
- `CertificateType`
  - Several predefined certificate labels exist, but runtime certificate records use `String type`, not this enum directly.

Models:

- `User`
  - Login identity.
  - Unique `email`.
  - `passwordHash`.
  - `fullName`, `role`.
  - Relations:
    - `managedEntity` via `EntityHead`.
    - `staffProfile` via `UserProfile`.
    - `auditLogs`.
    - requested/reviewed approvals.

- `Entity`
  - External or organization entity.
  - Stores category, entity code, security/program/QCP/contract dates.
  - Stores ASCO details and optional linked `ascoUser`.
  - Stores plaintext generated `password` for CSO visibility.
  - Has `staffMembers` and `certificates`.
  - Indexed by name and contract expiry.

- `Staff`
  - Person profile.
  - May be KIAL internal (`isKialStaff`) or attached to external entity.
  - `empCode` unique.
  - Optional linked `User`.
  - Stores AEP/terminal/airport/zone/contact/password/status fields.
  - Has many `Certificate`.

- `Certificate`
  - Staff certificate.
  - `type` string.
  - Date fields: issued, valid from/to.
  - `docUrl`.
  - Proposed renewal fields.
  - Status.
  - Relation to `Staff`.
  - Indexed by staff, status, validTo, type.

- `EntityCertificate`
  - Certificate attached directly to `Entity`.
  - Type, validity, doc URL, status.
  - Timestamps.

- `AuditLog`
  - Action string, user relation, timestamp.

- `ApprovalRequest`
  - Generic approval workflow.
  - `entityType`, `entityId`, `action`, optional JSON `payload`.
  - Requested/reviewed user relations.
  - Status and timestamps.

- `ConfiguredCertificateType`
  - Admin-configured certificate type names.
  - `applicableTo`: KIAL, ENTITY, ALL.
  - Optional department.

#### `prisma/seed.js`

Function:

- `main()`
  - Creates Prisma client.
  - Creates/upserts CSO admin user:
    - `admin@kial.com`
    - password `admin123`
  - Creates/upserts sample entity-head user:
    - `asco@sample-agency.com`
    - password `entity123`
  - Upserts sample entity `k001`, linked to entity-head user.
  - Creates sample staff if missing.
  - Creates/upserts staff user:
    - `john.doe@sample-agency.com`
    - password `staff123`
  - Links staff to user if not already linked.
  - Creates sample staff certificates if none exist.
  - Creates sample entity certificates if none exist.
  - Writes audit log.
  - Prints login credentials.
  - Disconnects Prisma in `finally`.

Connections:

- Configured in `prisma.config.js` as the seed command.
- Run through `pnpm db:seed`.

#### `prisma/migrate_cert_dates.js`

Function:

- `migrateCertificateDates()`
  - One-off migration helper.
  - Reads old staff date columns using raw SQL because those fields may not exist in the current Prisma schema.
  - For each staff row, creates certificate records for:
    - AVSEC_BASIC
    - PCC
    - MEDICAL
    - AEP
  - Skips a certificate if same type already exists for the staff.
  - Logs created/skipped/error counts.
  - Disconnects Prisma and pool.

Connections:

- Intended to be run manually during schema migration steps, not during normal app runtime.

#### `prisma.config.js`

Exports Prisma CLI config:

- Schema: `prisma/schema.prisma`.
- Migrations path: `prisma/migrations`.
- Seed: `node prisma/seed.js`.
- Datasource URL: `DATABASE_URL`.

#### `prisma/migrations/migration_lock.toml`

Tracks migration provider metadata. Prisma uses it to ensure migrations were created for the correct provider (`postgresql`).

#### Migration SQL folders

Each migration folder contains `migration.sql`.

- `20251213072727_init`
  - Initial schema migration.
- `20251220114307_add_entity_certificates`
  - Adds entity-level certificate support.
- `20251225121109_add_avsec_courses`
  - Adds AVSEC course-related schema changes.
- `20260118_add_performance_indexes`
  - Adds indexes for performance-sensitive queries.
- `20260220170914_schema_normalization`
  - Normalizes schema toward current models/fields.
- `20260220174846_add_empcode_unique`
  - Adds uniqueness around staff employee code.
- `20260221102659_add_staff_password`
  - Adds staff plaintext password reference field.
- `20260225195002`
  - Later migration; inspect SQL before manual DB operations because folder name has no descriptive suffix.

### 5.9 Root backend scripts and operational files

#### `package.json`

Defines backend metadata, dependencies, and scripts.

Scripts:

- `start`: `node server.js`
- `dev`: `nodemon server.js`
- `prisma:generate`: generate Prisma client
- `prisma:migrate`: run Prisma dev migrations
- `prisma:studio`: open Prisma Studio
- `prisma:reset`: reset DB through Prisma
- `db:push`: push schema to DB
- `db:seed`: run `prisma/seed.js`
- `test`: placeholder that exits with error

Important dependencies:

- Express, Prisma, PostgreSQL, JWT, bcrypt, multer, xlsx, nodemailer, node-cron, date-fns, security middleware.

#### `pnpm-lock.yaml`

Lockfile for exact backend dependency resolution. It should be committed to keep installs reproducible.

#### `nodemon.json`

Configures nodemon to ignore:

- `uploads/*`
- `node_modules/*`

This prevents file uploads from restarting the dev server.

#### `Dockerfile`

Builds backend Docker image:

- Uses `node:20-alpine`.
- Installs `pnpm`.
- Installs `openssl` for Prisma.
- Copies package files and installs dependencies.
- Copies Prisma schema and generates Prisma client.
- Copies application source.
- Exposes port `5000`.
- Starts with `pnpm start`.

#### `.env.example`

Environment template. Expected variables include database URL, JWT secret/expiry, SMTP values, port/cron settings depending on deployment.

#### `.gitignore`

Backend ignore rules for local/generated files.

#### `README.md` and `QUICKSTART.md`

Human documentation for backend setup and quick local usage. These do not affect runtime but should be kept aligned with scripts/env vars.

#### `KIAL-AVSEC-API.postman_collection.json`

Postman collection for manual API testing. It documents or stores example API calls for the backend routes.

#### `debugExcel.js`

Purpose:

- Debug helper for Excel import layout.

Behavior:

- Reads file path from `process.argv[2]`.
- Loads first sheet with `xlsx`.
- Copies top-row merged header values into second-row cells when bottom cell is empty.
- Converts from row 2 onward into JSON.
- Searches for a row whose `Name` or `Full Name` contains `REJITH`.
- Prints that row as JSON.

Use:

- Manual troubleshooting when Excel headers/import parsing are incorrect.

#### `fetchStaff.js`

Function:

- `main()`
  - Loads all KIAL staff (`isKialStaff: true`).
  - Includes linked user and certificates.
  - Prints JSON to console.
  - Disconnects Prisma.

Use:

- Manual inspection/debugging of imported KIAL staff.

#### `generate_entity_passwords.js`

Function:

- `main()`
  - Finds entities where `password` is `null`.
  - For each entity:
    - Generates password.
    - Hashes it.
    - Updates `Entity.password` with plaintext.
    - If linked ASCO user exists, updates `User.passwordHash`.
    - Logs entity name, ASCO email, and generated password.
  - Disconnects Prisma and pool, then exits.

Use:

- One-time backfill for existing entities missing generated passwords.

#### `check-entities.js`

Function:

- `main()`
  - Loads all entities selecting only `id` and `name`.
  - Prints them as JSON.
  - Warns if no entities exist.
  - Disconnects Prisma.

Use:

- Simple database connectivity/entity sanity check.

#### `clean_junk_data.js`

Function:

- `main()`
  - Looks for staff rows whose names are junk/import artifact labels:
    - `Add+ Option`
    - `Scroll Option`
    - `Other AvSec FunctionalTrainings`
    - variants with different casing/spaces.
  - Deletes certificates for those staff IDs.
  - Deletes staff records.
  - Logs counts.
  - Disconnects Prisma.

Use:

- Cleanup after Excel imports accidentally interpreted dropdown/section labels as staff rows.

#### `test-expiry-check.js`

Functions:

- `checkConnection()`
  - Creates Prisma client.
  - Attempts DB connection.
  - Logs success/failure.
  - Disconnects and returns boolean.
- `runTest()`
  - Validates `DATABASE_URL`.
  - Calls `checkConnection`.
  - Runs `checkExpiringCertificates`.
  - Measures and logs duration.
  - Exits process.

Use:

- More complete manual test for reminder system and DB connectivity.

#### `test-email-reminders.js`

Function:

- `runTest()`
  - Calls `checkExpiringCertificates`.
  - Logs success/failure.
  - Exits process.

Use:

- Lightweight manual email reminder test.

### 5.10 Upload folders and stored files

#### `uploads/`

Purpose:

- Root upload folder.
- Excel imports are temporarily written here by `uploadMiddleware`.
- Import controllers delete uploaded Excel files after processing.

#### `uploads/documents/`

Purpose:

- Persistent document storage for certificates and entity certificates.
- Files are served through Express at `/uploads`.
- Database `docUrl` values normally store relative URLs like `/uploads/documents/<filename>`.

Current tracked examples:

- `1778096256679-8vn44b.png`
- `1778103552441-f1smyf.png`
- `1778430550546-497kkb.pdf`

Notes:

- The frontend `DocumentPreview` turns a relative `docUrl` into a full URL and loads it in an iframe.
- `fileHelper.deleteUploadedFile` only deletes local files inside `uploads`.

---

## 6. Frontend (web) — every file and folder

Paths relative to `frontend/`.

### 6.1 Entry and shell

| File | Purpose |
|------|---------|
| **`index.html`** | Vite HTML shell; mounts `#root`. |
| **`src/main.jsx`** | React 18 `createRoot`, `StrictMode`, imports **`index.css`**, renders **`App`**. |
| **`src/App.jsx`** | **`BrowserRouter`**, **`AuthProvider`**; defines all **`Route`**s; **`DashboardRouter`** role redirect; fallback `*` → `/`. Imports **`ProtectedRoute`**, **`Layout`**, all page components. (Contains unused imports in current source: `useState`, `useEffect`, `entityAPI`, `staffAPI`, `adminAPI` — harmless at runtime.) |
| **`src/index.css`** | Global styles, Tailwind layers, custom utilities (e.g. scrollbar, animations). |

### 6.2 Config and tooling

| File | Purpose |
|------|---------|
| **`vite.config.js`** | `@vitejs/plugin-react`; dev server **port 3000**; proxy **`/api`** → `http://localhost:5000`. |
| **`tailwind.config.js`** | Tailwind 4 configuration. |
| **`postcss.config.js`** | PostCSS pipeline (`@tailwindcss/postcss`, autoprefixer). |
| **`package.json`** | `dev`, `build`, `preview`, `lint`. |
| **`pnpm-lock.yaml`** | Lockfile. |
| **`eslint`** (via package.json) | Lint React. |
| **`Dockerfile`** | Build + nginx (§2.3). |
| **`nginx.conf`** | SPA `try_files`, proxy `/api` and `/uploads` to backend. |
| **`.env.example`** | `VITE_API_BASE_URL` etc. |
| **`.gitignore`** | Ignore rules. |
| **`README.md`**, **`QUICKSTART.md`** | User docs. |

### 6.3 Context

| File | Exports | Purpose |
|------|---------|---------|
| **`src/context/AuthContext.jsx`** | `AuthProvider`, `useAuth` | Reads/writes `localStorage` `token` + `user`; **`login`** calls `authAPI.login`; **`logout`** clears storage; exposes `loading`, `isAuthenticated`. |

### 6.4 API client

| File | Exports | Purpose |
|------|---------|---------|
| **`src/services/api.js`** | `api` (axios instance), **`authAPI`**, **`adminAPI`**, **`entityAPI`**, **`staffAPI`** | Base URL `VITE_API_BASE_URL` or `http://localhost:5000/api`; request interceptor adds Bearer token; response interceptor clears storage on 401 and redirects to `/login`. Maps endpoints to backend `/admin`, `/entity`, `/staff`, `/auth`. **Profile/change-password paths may not match backend** (see §3.1). |

### 6.5 Utils

| File | Exports | Purpose |
|------|---------|---------|
| **`src/utils/helpers.js`** | `formatDate`, `formatDateTime`, `getDaysUntilExpiry`, `getCertificateStatus`, `getStatusColor`, `getApprovalStatusColor` | `date-fns` parsing/formatting for UI badges and labels. |
| **`src/utils/reportGenerator.js`** | `generateDashboardPDF`, `downloadBlob`, `generateEntityDashboardPDF` | jsPDF + autotable. **`generateDashboardPDF(stats)`** — nested helpers (`setColor`, `drawRoundedRect`, `formatDate`) build multi-section CSO compliance PDF (cover, metrics, tables). **`downloadBlob(blob, filename)`** triggers browser download. **`generateEntityDashboardPDF(dashboard, totals)`** — entity-head oriented export with similar layout patterns. |
| **`src/utils/interFontBase64.js`** | `interFontBase64` | Placeholder/base64 fragment for optional PDF font embedding. |

### 6.6 Public assets

| Path | Purpose |
|------|---------|
| **`src/public/kial.svg`** | Brand logo used in `Layout`, `Login`. |

### 6.7 Components (`src/components/`)

| File | Main symbols | Purpose |
|------|----------------|---------|
| **`ProtectedRoute.jsx`** | `ProtectedRoute` | Loading gate; unauthenticated → `/login`; wrong role → `/`. |
| **`Layout.jsx`** | `Layout` | Sidebar (collapsible), mobile drawer, role-based nav groups, user chip, logout, page chrome. |
| **`LoadingSpinner.jsx`** | `LoadingSpinner` | Sized spinner; optional full-screen centering. |
| **`Alert.jsx`** | `Alert` | Typed alert (success/error/warning/info) with icons. |
| **`Modal.jsx`** | `Modal` | Accessible overlay modal; locks body scroll; optional footer. |
| **`StatusBadge.jsx`** | `StatusBadge` | Approval status or certificate validity badge using `helpers` colors. |
| **`DocumentPreview.jsx`** | `getDocFullUrl`, `DocumentPreview` | Full-screen iframe preview; resolves relative `docUrl` against API origin; download/open tab. |
| **`CertificatesPage.jsx`** | `CertificatesPage` | Shared certificate management UI. **State:** certificates list, configured types, modals, form fields, preview URL. **Effects:** `loadCertificates` on mount (parallel: `fetchCertificates()` + `authAPI.getPublicCertificateTypes({ applicableTo: 'ENTITY' })`). **Handlers:** `handleOpenModal` / `handleCloseModal`; `handleSubmit` builds `FormData` (type, dates, department, file, staffId) and calls create or update API; `handleDelete` confirms and calls delete API; inline filtering `filteredCertificates`; summary stats (`totalCerts`, `expiringCerts`) using `getCertificateStatus` / `getDaysUntilExpiry`. Renders table, badges, `Modal`, `DocumentPreview`. Injected props: `title`, `description`, `fetchCertificates`, `createCertificate`, `updateCertificate`, `deleteCertificate`, optional `staffList`, `showStaffColumn`. |

### 6.8 Pages — auth

| File | Component | Purpose |
|------|-----------|---------|
| **`src/pages/Login.jsx`** | `Login` | Email/password form; `useAuth().login`; error state; navigates to `/` on success. |

### 6.9 Pages — CSO (`src/pages/cso/`)

| File | Component | Typical data/API |
|------|-----------|------------------|
| **`CSODashboard.jsx`** | `CSODashboard` | `adminAPI.getDashboard`; charts, compliance summary, PDF via `reportGenerator`. |
| **`EntitiesPage.jsx`** | `EntitiesPage` | Entity list, filters, links to details; `adminAPI` entity endpoints. |
| **`EntityDetailsPage.jsx`** | `EntityDetailsPage` | Single entity; staff, entity certs; local `StatusBadge` helper. |
| **`StaffManagementPage.jsx`** | `StaffManagementPage` | KIAL staff table, filters, `KIAL_DEPARTMENTS`; `adminAPI.getStaff` / export. |
| **`StaffDetailsPage.jsx`** | `StaffDetailsPage` | Staff profile + certificates; CSO edit. |
| **`AddStaffPage.jsx`** | `AddStaffPage` | Create staff form; departments/zones constants. |
| **`ImportDataPage.jsx`** | `ImportDataPage` | Excel upload flows for entities, KIAL staff, entity staff. |
| **`Export`** | (via pages) | Uses `adminAPI.exportEntities` / `exportStaff` with blobs. |
| **`ApprovalsPage.jsx`** | `ApprovalsPage` | Pending `ApprovalRequest` list; approve/reject via `adminAPI.approveCertificate` (PUT `/admin/approvals/:id`). |
| **`AuditLogPage.jsx`** | `AuditLogPage` | `adminAPI` audit log fetch (client shape: `logs` + `total` from backend). |
| **`SystemOverviewPage.jsx`** | `SystemOverviewPage` | Extended analytics/overview. |
| **`CertificateTypesPage.jsx`** | `CertificateTypesPage` | CRUD for configured certificate types; `KIAL_DEPARTMENTS`. |

### 6.10 Pages — entity head (`src/pages/entity/`)

| File | Component | Purpose |
|------|-----------|---------|
| **`EntityDashboard.jsx`** | `EntityDashboard`, local `StatusBadge` | `entityAPI.getDashboard`; compliance widgets; may include entity certificate sections per current UI. |
| **`EntityStaffPage.jsx`** | `EntityStaffPage` | Staff list CRUD; approval pending states. |
| **`EntityStaffDetailsPage.jsx`** | `EntityStaffDetailsPage` | Shared route for CSO and entity head (`/entity-staff/:id`); detail view. |
| **`EntityCertificates.jsx`** | `EntityCertificates` | Loads staff list via `entityAPI.getStaff`, renders **`CertificatesPage`** with entity certificate API bindings. |

### 6.11 Pages — staff (`src/pages/staff/`)

| File | Component | Purpose |
|------|-----------|---------|
| **`StaffProfile.jsx`** | `StaffProfile` | `staffAPI.getProfile` / `updateProfile`. |
| **`StaffCertificates.jsx`** | `StaffCertificates` | Self-service certificates; helpers `getBadgeStyle`, `getStatusLabel`; uses `staffAPI`. |

---

## 7. How backend and frontend connect (quick reference)

| Frontend API object | Backend prefix | Auth |
|---------------------|----------------|------|
| `authAPI` | `/api/auth` | Mixed public/protected |
| `adminAPI` | `/api/admin` | CSO (mostly) |
| `entityAPI` | `/api/entity` | ENTITY_HEAD (matches duplicate mount) |
| `staffAPI` | `/api/staff` | STAFF |

Document and preview URLs: UI builds full URL as **origin from `VITE_API_BASE_URL`** without `/api` + **`docUrl`** path → loads from Express **`/uploads`** static.

---

## 8. Mobile app (`mobile/`) — brief

Not requested in the same depth as web, but present in the monorepo.

- **Stack**: Expo, React Native, React Navigation (stack + tabs), Axios, AsyncStorage.
- **`src/services/api.js`**: Dynamic base URL from Expo debugger host; mirrors many `admin` / `entity` / `staff` endpoints (some paths may differ from backend — verify before production).
- **Screens**: Parallel CSO, entity, and staff flows (`CSODashboardScreen`, `EntitiesListScreen`, `EntityStaffListScreen`, `StaffCertificatesScreen`, etc.).
- **Navigation**: `RootNavigator.jsx`, `CSOTabs.jsx`, `EntityTabs.jsx`, `StaffTabs.jsx`.

For a full mobile file-by-file breakdown, repeat the same documentation pattern used for `frontend/src` against `mobile/src`.

---

## 9. Known implementation inconsistencies (for maintainers)

- **`authController.changePassword`**: likely inconsistent with schema (`password` vs `passwordHash`; missing `bcrypt` import; extra `auditLog` fields).
- **`adminController` dashboard entity expiry**: uses `securityClearanceTo` / `securityProgramTo` — not defined on current Prisma `Entity` model.
- **`entityController.updateEntityCertificate`**: references `certificate` before assignment when handling `req.file`.
- **Frontend `authAPI`**: `/auth/profile` vs backend `/auth/me`; change-password HTTP method.
- **`databaseHelpers.js`**: schema drift — treat as legacy until aligned or removed.

---

*Generated from repository source layout and file contents. Update this document when adding routes, models, or major UI flows.*
