# Processing Engine (FastAPI)

This service provides an asynchronous data-cleaning backend for the Insight AI frontend.

## 1) Install dependencies

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## 2) Run server

```bash
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

## 3) API Endpoints

- `POST /upload` (multipart file) -> starts background cleaning and returns `202 Accepted`
- `GET /jobs/{job_id}` -> progress, status, and summary
- `GET /jobs/{job_id}/download` -> download cleaned CSV when complete
- `GET /health` -> health check

## 4) Frontend integration env

Set this in your Next.js environment (optional if using default):

```bash
NEXT_PUBLIC_PROCESSING_API_URL=http://localhost:8000
```

## 5) Gemini integration (optional)

Set API key in environment (do not hardcode in source):

```bash
set GEMINI_API_KEY=your_key_here
```

When configured, backend samples 10 cleaned rows and sends column names + sample to Gemini to infer:
- labeled/unlabeled
- label name
- regression/classification/none
- suggested model type (`supervised`, `unsupervised`, `timeseries`)
- target label

The dashboard upload flow sends files to this backend and the modal polls progress from `GET /jobs/{job_id}`.

## 6) OTP Email To Gmail (Login / Signup)

The auth flow sends OTP codes through backend email delivery.

### Gmail quick setup (recommended)

Set these environment variables before running backend:

```bash
set GMAIL_USER=your_account@gmail.com
set GMAIL_APP_PASSWORD=your_16_char_app_password
set GMAIL_FROM=your_account@gmail.com
```

Optional Gmail SMTP tuning:

```bash
set GMAIL_SMTP_HOST=smtp.gmail.com
set GMAIL_SMTP_PORT=587
set GMAIL_USE_TLS=true
set GMAIL_USE_SSL=false
```

### Force real email delivery (disable dev OTP fallback)

```bash
set AUTH_ALLOW_DEV_OTP=false
```

When `AUTH_ALLOW_DEV_OTP=false`, OTP requests fail if Gmail/SMTP is not configured, ensuring OTP is only accepted from user email inbox.

### Frontend flow

1. User enters email and clicks `Send OTP`.
2. OTP arrives in Gmail.
3. User types OTP into the verification area (`Enter 6-digit OTP from Gmail`) and clicks `Verify Email`.
4. Sign in / Sign up proceeds only after verification.
