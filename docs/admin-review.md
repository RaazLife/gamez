# Gamez reviewer dashboard setup

The reviewer dashboard is available at `/admin`. It uses Supabase Auth for sign-in, a server-side email allowlist for authorization, and the Supabase service-role client only inside protected server routes. There is no public sign-up form and no service key in browser code.

## One-time setup

1. In the Supabase Dashboard for the Gamez project, create or invite a reviewer account under **Authentication → Users**. Use an individual account with a strong password; enable MFA where available.
2. In Vercel project settings, add `GAMEZ_ADMIN_EMAILS` as a server-only environment variable containing the exact reviewer email address(es), comma-separated if needed. Do not prefix it with `NEXT_PUBLIC_`.
3. Confirm the server has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` set. The service-role key must remain secret and server-only.
4. Redeploy, then open `https://gamez-psi.vercel.app/admin` and sign in with the allowlisted Supabase Auth account.

For local development, put the same settings in `.env.local` (never commit that file). The dashboard fails closed if the allowlist or server-side review database is missing.

## Reviewing a submission

- The queue defaults to `pending`; use the filters to view other statuses. The dashboard returns at most the latest 100 matching rows.
- For an uploaded build, **Download private ZIP** creates a one-minute signed download link after server-side reviewer authorization. The source object stays in the private `game-submissions` bucket.
- Use **Mark reviewing**, **Approve**, or **Reject** and optionally enter internal reviewer notes. Updates are allowed only while a submission is `pending` or `reviewing`.
- Approval is a review decision only. It does not publish the game or make the ZIP public. Publishing is a separate action shown only on an approved submission.
- Before selecting **Set up publishing**, complete the safety and rights review in `partner-onboarding.md`. In the publishing form, enter a public HTTPS launch URL on a separate approved host, a private agreement-record ID (not a public document link), the signed date, and specific hosting/safety review notes. Confirm both the signed agreement and safe hosting checkboxes, then select **Publish game**. The listing goes live immediately.
- Uploaded ZIPs stay in the private `game-submissions` bucket. The publishing endpoint will not use the ZIP itself as a public URL; deploy the reviewed build to an approved external HTTPS host first. The public game is sandboxed separately from the Gamez origin.
- Agreement references, reviewer identity, and hosting review notes are retained on the private side of the publishing table. Public roles receive column-level access only to the player-facing catalogue fields.
