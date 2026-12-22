# Clinic website

Connects patients with the right doctor through an AI care assistant.

## How it works

1. **The patient tells the assistant what's wrong.** For example, "itchy rash on my arms for a week". The assistant picks the right specialty (here, a Dermatologist) and shows matching doctors with their open times.
2. **The patient taps a time.** This sends a *request* to that doctor. It shows as **Awaiting doctor** in the patient's account.
3. **The doctor accepts or declines.** Requests appear on the doctor's dashboard under **New appointment requests**.
   - **Accept**: the appointment is confirmed and the patient sees it straight away.
   - **Decline**: the assistant passes the request on, and the patient sees "Moved here by the assistant". It tries another doctor of the **same specialty** first, then a **General Physician**. It keeps the same time if that doctor is free, otherwise it picks the nearest open time. If that doctor declines too, the request moves on again. If nobody is free, the patient is asked to pick another time.
4. **The visit.** On the day, the front desk checks the patient in and the doctor runs the visit. The visit summary and prescription appear in the patient's account.

| Who | What they do |
|---|---|
| **Patients** | Chat with the assistant, send requests, see which ones are confirmed or redirected, read visit summaries. |
| **Doctors** | Accept or decline requests, see today's schedule, run visits, write records and prescriptions. |
| **Front desk** | See the day's list, check patients in, book walk-ins and phone calls (these are confirmed straight away). |
| **Admin** | Add doctors and staff, set each doctor's hours, edit clinic details, see activity. |

## Demo accounts

With `DEMO_MODE=true` in `.env` (the default here), an empty database is filled with sample data:
- 8 doctors: 2 General Physicians, 2 Cardiologists, a Dermatologist, an Orthopedist, a Pediatrician and an ENT specialist.
- 3 patients and a front-desk account.
- A few appointments.

The sign-in page lists each demo account; click one to sign in. To watch a request go back and forth, open the patient and a doctor in two browser windows (or one normal and one private window).

To start fresh at any time, stop the server, delete `clinic.db`, `clinic.db-shm` and `clinic.db-wal`, and start it again. For real use, set `DEMO_MODE=false` and start with an empty database.

## AI assistant

- **Care assistant (patient chat)** always works:
  - With a Claude key, Claude holds the conversation and uses the clinic's tools: recommend doctors, check open times, send or cancel requests, and check request status.
  - Without a key, a built-in assistant does the same core job: symptom → specialty → doctors with open times → request. It also handles clinic hours and request status.
  - Either way, it tells people to call emergency services when they describe an emergency.
- **Doctor note assistant** (needs Claude): turns the doctor's quick notes into a structured visit record, plain-language advice for the patient, and safety flags such as allergy conflicts. The doctor reviews the draft before saving.
- **History at a glance** (needs Claude): summarizes a returning patient's past visits for the doctor.

To connect Claude, run `ant auth login`, or add your key to `.env` and restart the server:

```
ANTHROPIC_API_KEY=sk-ant-...
```

## Run it

```bash
npm install
npm run dev        # website at http://localhost:3000, API on :5001
npm test           # API tests on throwaway databases (including the request/redirect flow)
```

The admin account's number is `ADMIN_PHONE` in `.env` (default `+15550000001`). No SMS provider is connected yet. With `DEV_OTP=true`, the sign-in code is shown on screen; connect an SMS service and set `DEV_OTP=false` before going live.

## Project layout

- `server/`: Express API with SQLite (`clinic.db`). AI features live in `server/services/aiService.ts`.
- `client/src/`: React app. Pages are grouped by role under `pages/`. Shared UI is in `components/`.
