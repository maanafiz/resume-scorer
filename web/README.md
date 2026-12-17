# Resume Scorer (web)

Next.js app for the scorer in the folder above. It reads the resume in the browser (PDF, Word or text), so the file never leaves the device, and gives:

- match score (same formula and settings as `scorer.py`)
- hard and soft skills, with resume and posting counts
- searchability, recruiter tips and formatting checks
- the posting and resume with matched and missing skills highlighted
- recent scans, kept in the browser only

## Run

```
npm install
npm run dev
```

## Settings (environment variables)

| Name | What it does |
| --- | --- |
| `AUTH_SECRET` | Signs the sign-in cookie. Any long random string. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client. Sign-in turns on once both are set. |
| `ALLOWED_EMAILS` | Optional. Comma-separated emails allowed to sign in. Empty means any Google account. |

Google OAuth redirect URI: `https://<your-domain>/api/auth/callback/google`.

## Keeping it in step with the Python scorer

- After changing `skills.py`: `npm run skills` (rewrites `lib/skills.json`).
- `npm run compare` scores the same files with both versions and flags any difference.
