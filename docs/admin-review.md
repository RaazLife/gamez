# PlayThox reviewer dashboard setup

The reviewer dashboard is available at `/admin`. It uses Supabase Auth for sign-in, a server-side email allowlist for authorization, and the Supabase service-role client only inside protected server routes. There is no public reviewer sign-up form and no service key in browser code. Developers use verified PlayThox accounts at `/developers/dashboard`; developer access does not grant reviewer privileges.

## One-time setup

1. In the Supabase Dashboard for the PlayThox project, create or invite a reviewer account under **Authentication → Users**. Use an individual account with a strong password; enable MFA where available.
2. Apply the migrations in `supabase/migrations/` to the PlayThox project, including `20261209053201_add_developer_portal_and_artwork_review.sql` before opening developer tools.
3. In Vercel project settings, add `GAMEZ_ADMIN_EMAILS` as a server-only environment variable containing the exact reviewer email address(es), comma-separated if needed. Do not prefix it with `NEXT_PUBLIC_`.
4. Confirm the server has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` set. The service-role key must remain secret and server-only.
5. Redeploy, then open `https://gamez-psi.vercel.app/admin` and sign in with the allowlisted Supabase Auth account.

For local development, put the same settings in `.env.local` (never commit that file). The dashboard fails closed if the allowlist or server-side review database is missing.

## Reviewing a submission

- The queue defaults to `pending`; use the filters to view other statuses. The dashboard returns at most the latest 100 matching rows.
- For an uploaded build, **Download private ZIP** creates a one-minute signed download link after server-side reviewer authorization. The source object stays in the private `game-submissions` bucket.
- Use **Mark reviewing**, **Approve**, or **Reject** and optionally enter internal reviewer notes. Updates are allowed only while a submission is `pending` or `reviewing`.
- Approval is a review decision only. It does not publish the game or make the ZIP public. Publishing is a separate action shown only on an approved submission.
- Before selecting **Set up publishing**, complete the safety and rights review in `partner-onboarding.md`. For a hosted submission, enter its public HTTPS game URL on a separate approved host. For an uploaded submission, no external game URL is needed: publishing validates the ZIP and deploys the extracted static files to the separate public `game-builds` bucket on the Supabase storage origin. Both source types require a private agreement-record ID (not a public document link), the signed date, specific hosting/safety review notes, and confirmation of both release safeguards. Select **Publish game** only after those checks; the listing goes live immediately.
- Uploaded ZIPs remain in the private `game-submissions` bucket. The publisher rejects malformed archives, unsafe paths, symbolic links, executable files, nested archives, oversized files, and builds without a root `index.html`. Validated files are placed under a unique release path in `game-builds`; the raw ZIP is never made public. Supabase serves stored HTML as plain text, so the player fetches the root entry as text, creates a `text/html` Blob URL, and opens it in the existing opaque-origin sandbox. A base URL points relative assets back to that release directory; the original ZIP remains private.
- Thumbnail changes submitted through `/developers/dashboard` appear separately in the reviewer queue. Compare the private proposed image with the current live art. **Approve thumbnail** copies a verified JPEG/PNG/WebP image into the public `game-artwork` bucket; **Reject** removes the private staged file. Developers cannot overwrite the public image directly.
- The reviewer dashboard reports aggregate first-party PlayThox house-promotion impressions and clicks separately from paid monetization. It also lists developer interest in future paid placements; this is only a contact signal. House promotions are not paid ads or developer revenue. No paid provider, revenue-share program, or payout path is active.
- Agreement references, reviewer identity, and hosting review notes are retained on the private side of the publishing table. Public roles receive column-level access only to the player-facing catalogue fields.
