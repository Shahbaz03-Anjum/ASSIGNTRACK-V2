# AssignTrack

AssignTrack is a full-stack assignment management platform for students, faculty, and administrators. The existing login UI is preserved and now authenticates against an Express API with JWT sessions, bcrypt password hashing, role checks, persistent development data, real multipart uploads, grading, and notifications.

## Stack

- React 19 and Vite
- Node.js and Express
- JSON persistence for local development (replaceable with MongoDB)
- JWT and bcryptjs authentication
- Multer file uploads

## Run locally

Install dependencies, then run both services:

```bash
npm install
npm run dev:full
```

The frontend is available at `http://localhost:5173` and the API at `http://localhost:5000`. `npm run server` starts only the API; `npm run dev` starts only Vite.

The API creates `server/data/assigntrack.json` and stores uploaded files in `server/uploads/` on first start. Both are ignored by Git.

## Development accounts

These seeded accounts are for local development only:

| Role | Username | Password |
| --- | --- | --- |
| Admin | `admin` | `Admin@123` |
| Faculty | `faculty` | `Faculty@123` |
| Student | `student` | `Student@123` |

## Main API areas

- `/api/auth`: login, registration, session lookup, logout
- `/api/students`: dashboard, assignments, submissions, grades, profile
- `/api/faculty`: assignments, submissions, evaluation, resubmission requests
- `/api/admin`: dashboard, users, subjects, assignments
- `/api/files/:filename`: authenticated submission downloads

Set `JWT_SECRET` and `PORT` in the environment for non-development use. Copy `.env.example` to `.env` to configure local values.

### Google login setup

Google login is implemented with Google's OAuth 2.0 authorization-code flow. It is intentionally disabled until credentials are supplied; the button will return a configuration error rather than pretending a login succeeded.

1. Create an OAuth 2.0 Web application credential in Google Cloud Console.
2. Add `http://localhost:5000/api/auth/google/callback` as an authorized redirect URI.
3. Copy `.env.example` to `.env` and fill `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `FRONTEND_URL`.
4. Restart `npm run server` or `npm run dev:full`.

Existing Google accounts are linked by email. New Google accounts receive the safe default `student` role; an admin can later manage the account.

The local JSON store is intentionally simple for a BSc project demo; a MongoDB adapter can replace `server/data/assigntrack.json` without changing the frontend API contract.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Login IDs, departments and activation

The administrator creates every login ID; nobody can self-register an ID that does not exist yet.

- **Departments** (Admin → Departments): add a department and choose its *short form*. It is suggested from the name
  (`BSc IT` → `bit`, `BSc Computer Science` → `bcs`) and can be edited. The short form is locked once students exist.
- **Student login IDs** (Admin → Login IDs → Students): pick batch year, department and a roll number (or a range).
  The ID is `<batch year 2 digits><short form><roll number>@aiktc.ac.in`, e.g. batch 2024 + `bit` + 14 → `24bit14@aiktc.ac.in`.
  Class (FY/SY/TY) and semester are derived from the batch year; subjects of that class and department enrol the student automatically.
- **Faculty login IDs**: name + department + a login ID (suggested as `firstname.lastname`).
- **Activation**: an ID created without a password is *pending*. The student activates it from **Create Account** (choosing a password)
  or with **Continue with Google**. If the admin sets a temporary password, the user must change it at first login.
- **Password reset**: *Forgot Password?* generates a one-time code (printed in the server console, valid 30 minutes; set
  `ALLOW_DEV_RESET_TOKEN=true` in development to have it returned to the browser). Admins can also issue a temporary password
  from Admin → Login IDs → Reset password. There is no email service in this project.

## Google login setup

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project → **APIs & Services → OAuth consent screen**
   (Internal if your college uses Google Workspace, otherwise External + add test users).
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   Authorized redirect URI: `http://localhost:5000/api/auth/google/callback` (use your real API URL when deployed).
3. Copy `.env.example` to `.env` and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (and `GOOGLE_REDIRECT_URI` if you changed it).
4. Restart the API. *Continue with Google* now signs in users whose `@aiktc.ac.in` Google account matches an admin-created login ID.
   It never creates accounts by itself. Without credentials the button returns to the login page with an explanatory message.

## Security notes

- `JWT_SECRET` is required in production (the API refuses to start without one); in development a random secret is generated.
- Failed logins are rate limited per IP + email; CORS is limited to `FRONTEND_URL` (+ `CORS_ORIGINS`); data files are written atomically with a `.bak` fallback.
- Run `npm test` for the API test suite (22 tests, uses a temporary data directory).

## Demo accounts

| Role | Login ID | Password |
|---|---|---|
| Student | 24bit14@aiktc.ac.in | Student@123 |
| Faculty | rahul.sharma@aiktc.ac.in | Faculty@123 |
| Admin | admin@aiktc.ac.in | Admin@123 |

These are shown as one-click chips on the login page. Remove `DEMO_ACCOUNTS` from `src/login.jsx` before a real deployment.

## MongoDB

By default data lives in `server/data/assigntrack.json`. To use MongoDB instead, set `MONGODB_URI` (and optionally `MONGODB_DB`) in `.env`:

- Local: `MONGODB_URI=mongodb://127.0.0.1:27017`
- Atlas: create a free cluster, add your IP under Network Access, create a database user, and use the `mongodb+srv://...` connection string.

On first start with an empty database, an existing `assigntrack.json` is imported (otherwise the demo accounts are created). After that MongoDB is the source of truth and the JSON file is no longer used. Each collection (users, subjects, assignments, submissions, ...) is stored as its own MongoDB collection, with the record `id` as `_id`.

## What's new in this version

- **MCQ marks are private.** Quizzes are still graded automatically, but students only see "submitted". Faculty see the marks; a quiz shows its marks to the student only if faculty grade it manually.
- **Notifications for every faculty update** (new, edited or withdrawn assignment, announcement, grade, resubmission, doubt reply).
- **Seen / unseen.** Faculty > *Seen / unseen* and *Announcements* show how many students opened each item, and who has not.
- **Announcements by year.** Choose FY, SY, TY or all years.
- **Admin:** suspend, unsuspend, sign out or permanently delete student and faculty accounts; a graphical **System report**; **Notifications** (alerts plus broadcasts to everyone, students, faculty, a year or a department); **System & security** (maintenance mode, activation switch, session length, lock-out and password rules, sign everyone out, audit log, backup download).
- **Profile pictures** for every role (stored in the database, resized in the browser).
- **Workload planner.** Students get a 14-day planner with a daily-hours limit and auto-plan; faculty get a deadline-load view that flags crowded days. Faculty can set an *estimated hours* value when creating an assignment.
- **Hardening:** password reset by email (set `SMTP_*`), sessions that can be revoked, uploads checked against their real file type, CSV exports, and a Dockerfile with MongoDB.

## PDF question papers

When creating an assignment, faculty can choose **Send a PDF of questions** instead of typing or importing questions. Students get a notification, download the PDF from the assignment, and upload their answers as a file; faculty mark it by hand. Only the assigned students, the faculty who owns it and admins can download the paper.

## Answer keys

- **MCQ quizzes:** in Create Assignment, use **Import Answer Key** with a PDF, DOCX or Excel key written like `1. B`, `2. C` (one per line; Excel can use a `Q No` and `Answer` column). It fills in the correct option of each multiple-choice question in order, and you can check them before creating.
- **PDF question papers:** attach an optional answer key file. Only the faculty who owns the assignment and admins can download it; students never see it.

## Email notifications

Every in-app notification is also emailed to the person's college address (or another address they set under **My Profile > Email notifications**). People can switch it off on their profile and admins can switch it off for everyone under **System & security**.

Set `SMTP_HOST` (and usually `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) in `.env`. Gmail works with an app password: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, your address as `SMTP_USER`, and the app password as `SMTP_PASS`. Without `SMTP_HOST` nothing is sent. Emails go out in the background, one at a time, so a slow mail server never slows the app.

## Deploying

```
cp .env.example .env     # set JWT_SECRET (and SMTP_* / Google if you want them)
docker compose up --build
```

Then open http://localhost:5000. The server also serves the built frontend, so `npm run build && NODE_ENV=production node server/index.js` works without Docker. Back up MongoDB with `mongodump`, or use *System & security > Download backup*.

## Tests

`npm test` runs the API tests (38, including importing real DOCX, PDF and Excel question banks). `npm run test:ui` runs the React component tests. `npm run test:all` runs both.

## Known limits

- Run a single server instance. Data is held in memory and written through to MongoDB, so two instances would overwrite each other.
- Uploaded files are kept on the server's disk (`server/uploads`). On hosts that wipe the disk, mount a persistent volume.
- Google sign-in, password-reset email and a live MongoDB connection must be set up with your own credentials (`.env`) and tried once on your side.
- There is no Microsoft sign-in; the button is a placeholder.
