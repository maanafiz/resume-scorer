# Resume Scorer (web)

Next.js app for the resume scorer. Its scoring engine is in `lib/`, shared with the command line in `scripts/scan.ts` (see the README one folder up). It reads the resume in the browser (PDF, Word or text), so the file never leaves the device, and gives:

- match score, with an optional keyword list for the posting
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
