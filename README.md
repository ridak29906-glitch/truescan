# True Scan AI

True Scan combines a React landing page and scan studio with a Flask API. The studio accepts text, JPEG/PNG/WebP, MP4/MOV, and WAV/MP3. It shows measured findings separately from illustrative reports.

## Run locally

Requires Node.js, npm and Python 3.11 or later. In this directory:

```powershell
Copy-Item .env.example .env
npm ci
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.venv\Scripts\python.exe backend/app.py
```

In a second terminal run `npm run dev` and open the printed URL. The homepage and its linked template pages use True Scan copy with the original licensed Mavelo layout, media, and interactions. Open `/studio.html#studio` for the scan studio, or `/studio.html#login` for sign-in. The Vite proxy forwards API calls to Flask on port 5100. `npm run build` builds both experiences. A deployment must route `/api/v1` to Flask and serve directory indexes for the template's linked pages.

The template preview uses the published Webflow style sheets, scripts, fonts, imagery, and videos. Its navigation, hero, footer, and browser icons use True Scan wordmarks and marks. The wordmarks are typeset in Phudu, the template's display font. Preview forms keep their original controls and display a local message without sending data.

The local workspace stores reports in SQLite and uses an isolated browser session identifier. Queue processing is bounded and in-process. Worker restarts can interrupt queued work, so deploy with durable workers before running public uploads.

## Configure Firebase

Enable Email/Password in Firebase Authentication. Enter your Firebase web app values as `VITE_FIREBASE_*` in `.env` and set the same `FIREBASE_PROJECT_ID` for Flask. Restart both services. Firebase Admin validates ID tokens on the API, and all report requests use the verified UID as the owner.

For Firestore, set `TRUESCAN_STORE=firestore` and give the backend Application Default Credentials. A new project can use the included `firestore.rules` to deny direct client database access. For an existing project, merge rules for `users/{uid}/scans` and `internal_scan_budgets` with existing access policies. Set `TRUESCAN_DEMO=0` for a deployed service. Keep service-account credentials and any paid API keys on the server.

## Scan budget and evidence

- Standard scans use local code and send zero requests to paid detection APIs.
- Authenticated Deep Review can make one OpenAI Responses request if `OPENAI_API_KEY`, `TRUESCAN_OPENAI_MODEL`, and a positive `TRUESCAN_DEEP_DAILY_CAP` are configured. A server-side daily reservation limits requests. The prompt contains check IDs and statuses only. This path requires live verification with your account.
- The 120-second processing budget uses best-effort stage checks after upload. It needs load testing, process-level timeouts, and durable queueing before it can be offered as a guaranteed end-to-end deadline.
- The catalog tracks all 41 checks. The local implementation performs W08 formatting-marker detection, W12 EXIF/quantization inspection, W21 container structure inspection, and W39 audio-header inspection. Quality gates can mark W14 or W33 blinded. W41 is optional adjudication of available evidence. Other detectors need model or provider work. Local metadata observations do not support an authenticity probability.
- The studio polls for a short report and shows a verdict, a brief explanation, and browser PDF export. Its summary API omits internal audit and detector output. The full authenticated report API remains available for technical use.
- Production evidence artifacts, public share links, the full Wall 41 debate, and Redis/RQ orchestration remain open.

## Visual asset

`public/forensic-portrait.png` was created with built-in image generation. Prompt: “Original editorial photograph for a forensic media verification product. Tight right-facing side profile of a fictional adult woman on black, fine monochrome film grain, with silver optical scan interference across the face. No text, frames, or logos.”

The sample WebM animates the original portrait and adds a scan line. The sample WAV uses synthesized tones. Both are illustrative demo assets.
