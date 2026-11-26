# CareSuite HMS — full-stack starter

This project contains:
- Frontend: HTML, CSS and vanilla JavaScript (`public/`)
- Backend: Node.js + Express REST API (`server/`)
- Database: SQLite via `better-sqlite3`
- Authentication: bcrypt password hashing + JWT bearer tokens

## Requirements
- Node.js 18 or newer
- npm

## Run locally
1. Extract the ZIP.
2. Open a terminal in the project folder.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Copy `.env.example` to `.env`.
5. Change `JWT_SECRET` to a random string of at least 32 characters. Set a strong `ADMIN_PASSWORD` (at least 12 characters) and your administrator email.
6. Start:
   ```bash
   npm start
   ```
7. Open http://localhost:3000 and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

The SQLite database is created automatically under `data/` on first run.

## API overview
All `/api` routes except login require `Authorization: Bearer <token>`.

- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/dashboard`
- For each resource `patients`, `doctors`, `appointments`, `bills`, `beds`, `pharmacy`, `lab`:
  - `GET /api/<resource>`
  - `POST /api/<resource>`
  - `PUT /api/<resource>/:id`
  - `DELETE /api/<resource>/:id`

## Important limitations before selling/deployment
This is a development starter, not a certified or production-ready clinical system. Before handling real patient data or selling it for clinical use, engage qualified engineering, security, legal and clinical reviewers. In particular, add and test:
- Role-based access control (admin, doctor, nurse, receptionist, pharmacist, lab, billing)
- Tenant isolation so one hospital cannot access another hospital's data
- Strong session lifecycle, refresh/revocation, MFA and account recovery
- Audit trails for every read/change/export of patient data
- HTTPS, secure secrets management, encrypted backups, restore drills and monitoring
- Input validation, pagination, automated tests, migrations and backup retention
- Clinical workflows, prescription safety, allergy/interaction checks, consent and medical record correction
- Applicable Indian data-protection, health-record, and interoperability requirements
- Independent penetration testing and operational support processes

The current starter has a single administrator account and a single hospital database. Do not expose it publicly or use real patient information until the above controls are implemented and reviewed.
