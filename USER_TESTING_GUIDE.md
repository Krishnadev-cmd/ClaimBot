# ClaimBot: user flow and manual testing guide

Use this guide to test what an admin and a contributor actually experience.
Production walkthrough: https://claim-sentry.vercel.app.
Local walkthrough: http://localhost:3000.

## 1. Understand the journey

1. An admin signs in and connects a GitHub account.
2. The admin enables ClaimBot for a repository.
3. A maintainer adds `help wanted` to a GitHub issue.
4. Contributors offer a completion time.
5. When bidding closes, ClaimBot assigns the highest-scoring eligible contributor.
6. The contributor gives progress updates and opens a linked pull request.
7. A maintainer reviews and merges the PR; ClaimBot marks the issue done.
8. If the contributor stops answering, ClaimBot warns them, releases the issue, and opens bidding again.

Typical successful path:

```text
Bidding -> Assigned -> In progress -> In review -> Done
```

Other paths include `Blocked`, `Stalled`, `Cancelled`, and `Needs maintainer`.

## 2. Prepare your test

- Use a test repository where you can create issues, labels, webhooks, and PRs.
- Use two GitHub accounts in separate browser profiles: one admin/bot account and one contributor.
- The admin account must be in the deployment's `ADMIN_LOGINS` and administer the repository.
- If the Rules page says only collaborators may bid, give the contributor repository access first.
- Keep the contributor different from the connected GitHub account. ClaimBot ignores incoming comments from the account it uses to post its own replies.
- Use a fresh issue for each independent scenario. Record its number and URL.

For production, confirm these first:

- [ ] `/api/health` returns HTTP 200 with `{"status":"ok"}`.
- [ ] `/board`, `/admin`, and `/calendar` load without a database warning.
- [ ] The app shows Production and has no simulator controls.
- [ ] Open **Rules** and record the actual bidding window, check-in interval, grace period, and extension limit.

Default timings are 48 hours for bidding, 24 hours between check-ins, 24 hours before a silent holder becomes stalled, and another 24 hours before release. Settings can change these values. Short promises can also cause earlier check-ins.

**Time on Vercel:** the background timer may stop when the instance is suspended. An admin can click **Run agent routine** to process actions that are already due. This button does not advance time or close bidding early. For fast testing, use section 5. Reliable unattended operation currently requires a continuously running server.

## 3. Test the main production journey

### P01: Sign in as an admin

1. Open the app in a signed-out browser.
2. Choose **Sign in with GitHub** and use the admin account.
3. Open **Admin**.

Expected:

- [ ] GitHub returns you to the app successfully.
- [ ] Your avatar/account matches the admin account.
- [ ] Admin settings load.
- [ ] In a separate contributor session, opening `/admin` does not expose admin controls.

Signing in and connecting GitHub are separate steps. Sign-in alone does not give ClaimBot repository access.

### P02: Connect GitHub and enable a repository

1. In **Admin -> GitHub access**, click **Connect GitHub**.
2. Authorize repository and webhook access (`repo` and `admin:repo_hook`).
3. Confirm **Connected as** shows the intended account.
4. Find your test repository under **Repositories** and turn its switch on.
5. On GitHub, open the repository's webhook settings and inspect the ClaimBot webhook.

Expected:

- [ ] The repository list loads; the list contains repositories the connected account administers.
- [ ] The selected repository shows **Active**.
- [ ] The webhook points to `https://claim-sentry.vercel.app/api/webhooks/github`.
- [ ] Its events cover issues, issue comments, pull requests, and pull request reviews.

If `GITHUB_TOKEN` is configured, it overrides the connected token for agent actions. The repository manager still requires an OAuth connection. For this walkthrough, use a consistent bot identity so comments and replies are handled predictably.

### P03: Bring a new issue onto the board

1. On GitHub, create an unassigned issue named `Manual test: successful delivery`.
2. Add the `help wanted` label, or the trigger label shown on **Rules**.
3. Open **Board** and select that issue. Refresh if necessary.

Expected:

- [ ] The issue appears with status **Bidding**.
- [ ] It has a bidding closing time.
- [ ] ClaimBot posts an opening comment on GitHub.
- [ ] GitHub shows `claimbot: bidding` when status-label syncing is enabled.

Enabling a repository does not import all its existing issues. Add the trigger label after enabling it. For an existing labelled test issue, remove and re-add the label to generate a new event.

### P04: Place an offer as a contributor

1. In the separate contributor browser, sign in and open the issue.
2. Choose a promise such as **3 days**, add a short pitch, and click **Claim for ...**.
3. Open **Your work** to find your offer.
4. Try placing a second offer on the same issue in the same round.

Expected:

- [ ] The score preview responds to changes in the promised time.
- [ ] The first offer is accepted and remains visible after reload.
- [ ] A second offer is prevented or rejected.
- [ ] A copy of the dashboard offer appears as a quoted comment on GitHub.

Alternative: as the contributor, comment `/claim 3 days` directly on the GitHub issue. Use a different issue if you already bid through the dashboard.

Offers and replies are mirrored to GitHub. Do not put private information in pitches or assume GitHub comments are hidden from other repository readers.

### P05: Close bidding and assign a winner

1. Wait until the closing time shown on the issue.
2. Allow the background routine to run, or click **Admin -> Run agent routine** after that time.
3. Refresh the issue, **Your work**, and GitHub.

Expected:

- [ ] Status changes to **Assigned** when at least one eligible offer exists.
- [ ] The winner is assigned on GitHub and sees the issue under their work.
- [ ] The result explains the scores; the fastest promise does not necessarily win.
- [ ] The winner has a deadline based on their promise, measured from assignment.
- [ ] A notification announces the result.

If multiple people bid, compare trust, speed, and current load rather than assuming who wins. With no eligible offers, bidding remains open for another window.

### P06: Give a progress update

1. As the winning contributor, open **Your work** or the issue.
2. Click **Working on it**.
3. Check the issue timeline and GitHub.
4. Then click **I'm stuck** and check again.

Expected:

- [ ] **Working on it** changes status to **In progress**.
- [ ] **I'm stuck** changes status to **Blocked** and schedules an earlier check-in.
- [ ] Updates appear in the timeline and are copied to GitHub.
- [ ] A different contributor cannot send a holder-only update.

You can also reply on GitHub as the holder: `Working on it, tests pass` or `I'm stuck, the tests keep failing`.
Timeline interpretation tags can say `AI: ...` or `rules: ...`; keyword fallback is supported behavior.

### P07: Open a PR, review it, and finish

1. As the holder, make a small change and open a **non-draft** PR in the test repository.
2. Put `Fixes #123` in the PR body, replacing `123` with your GitHub issue number.
3. Check the issue in ClaimBot.
4. As a maintainer, request changes on the PR.
5. As the holder, push another commit to the PR.
6. As a maintainer, approve and merge it.

Expected:

- [ ] Opening the ready PR changes status to **In review** and pauses check-ins/releases.
- [ ] Requesting changes returns it to **In progress** and resumes the clock.
- [ ] Pushing an update returns it to **In review**.
- [ ] Merging changes the issue to **Done** and updates the contributor's record.
- [ ] Trust increases for an on-time delivery; verify the record on **Contributors** or **Your work**.

The PR must be authored by the current holder and link the managed issue. A draft PR counts as progress but does not pause the clock. Closing a PR without merging returns the issue to **In progress**. Delivery timing is based on handing in the ready PR, not just the merge date.

## 4. Test alternate journeys

Use separate issues so one scenario does not change another's deadlines or extension allowance.

| ID | Action | Expected result |
| --- | --- | --- |
| A01 | Assign an issue to the contributor on GitHub, then add the trigger label. | ClaimBot adopts the existing holder as **Assigned**, with a deadline; there is no initial bidding round. |
| A02 | As a holder, click **Need 2 more days** before the deadline. | Deadline moves later, subject to the original promise cap; an extension notification appears. Default limit: one extension. |
| A03 | Request another extension after using the allowance. | With the default one-extension limit, ClaimBot releases the holder and reopens bidding, unless the failure threshold requires a maintainer. |
| A04 | Click **Hand it back**, then **Yes, hand it back**. | The holder is released, their record updates, and bidding reopens unless the failure threshold is reached. |
| A05 | During bidding, comment `/unclaim` as someone who bid. | Their offer is withdrawn; other offers remain. |
| A06 | As the current holder, comment `/unclaim`. | The assignment ends and the issue can reopen for bids. |
| A07 | Remove the trigger label while bidding is open. | The round is **Cancelled**. Removing the label after assignment does not by itself cancel that assignment. |
| A08 | As another contributor, watch an assigned issue; then have its holder hand it back. | The watcher receives an in-app notification that bidding reopened. |
| A09 | Set an active away period from **Your work**, then process check-ins during that period. | The contributor receives no new wins/check-ins during the break and is not penalized for that silence. |
| A10 | Open **Calendar** after bidding and winning an issue. Navigate months, select a day, toggle filters, and focus/hover events. | Relevant offers, round closing times, assignment history, deadlines, and check-ins are visible. Filters and day details work. Calendar times are UTC. |
| A11 | Copy the private calendar feed into a calendar application. | It loads calendar events. Treat the feed URL as private access to your calendar. |
| A12 | Open the notification bell after a win, check-in, or release; mark notifications read. | Notifications belong to the signed-in user and the unread count updates. |
| A13 | Repeatedly abandon assignments until the configured failure threshold is reached. | The issue becomes **Needs maintainer** rather than cycling through bidding indefinitely. |

## 5. Fast local demo: test silence without waiting days

Use a separate local development environment with SQLite and simulated GitHub. Do not point the simulator at your production database.

1. Set the following locally and start the app with `npm run dev`:

   ```dotenv
   APP_ENV=development
   APP_MODE=simulate
   DATABASE_URL=sqlite:claimbot-test.db
   LLM_ENABLED=false
   ```

2. Open http://localhost:3000 and sign in as `maintainer`.
3. Click **Load demo story** in the development toolbar. This replaces simulator data; use it before making your own local test issues.
4. Confirm the board contains demo issues #101 through #104.
5. Click **+2d**. Issue #101's bidding closes and Ann wins with the default demo settings.
6. Follow #102, which is already assigned to Cara. After the first 48 hours, it should be **Stalled**: a question was asked at 24 hours and went unanswered for 24 hours.
7. Click **+1d** again. Cara should be released and #102 should reopen for bidding.
8. Open an issue with a holder and use its simulator controls to submit a holder reply or simulate PR events.
9. Open **GitHub log** to inspect the comments, assignments, and labels that would have been sent.

Expected:

- [ ] Advancing the simulated clock processes time-based events immediately.
- [ ] Silence produces **Assigned -> Stalled -> Bidding**, with the old holder released.
- [ ] Reloading preserves the resulting status.
- [ ] No real GitHub issue or PR is modified by the simulator.

For your own scenario, click **New issue** and optionally choose an existing assignee. To test a reply before release, advance one day at a time and reply after the first check-in. A vague reply such as `hmm` should not stop the silence clock; an explicit working reply should.

## 6. Troubleshoot a failed test

| Symptom | What to check next |
| --- | --- |
| Repository list says GitHub answered 401. | In Admin, disconnect and reconnect GitHub. The stored token was rejected. Signing in alone does not replace the repository connection. |
| Repository list is empty. | Check the connected account's repository admin rights and any organization OAuth restrictions. The current list fetches up to 100 repositories, sorted by recent pushes. |
| Database banner, connection timeout, or `/api/health` returns 503. | Check Supabase project status, connection usage, and network restrictions. For Vercel, keep the transaction pooler URL on port 6543 and set Production `DATABASE_POOL_MAX=1`; redeploy after environment changes. |
| An issue never appears. | Confirm the repository webhook is enabled, add the trigger label after setup, and inspect its latest GitHub webhook delivery and response. |
| GitHub comments appear but do not change status. | Check that the author is the current holder and differs from the bot identity. Confirm the issue is still active. |
| Bidding/check-ins do not run on Vercel. | Wait until the action is due, then use **Run agent routine**. Test automatic scheduling separately on a continuously running server. |
| PR does not move the issue into review. | Check that it is non-draft, authored by the holder, and links the correct issue in its body. Inspect the PR webhook delivery. |
| Updates are duplicated. | Check that the same event has not been delivered through multiple installed ClaimBot webhooks. Re-delivering the same GitHub delivery ID should not repeat processing. |

Capture the page URL, account role, issue/PR number, exact action, expected result, actual result, timestamp, and any response `detail` or error reference. Do not copy cookies, access tokens, database passwords, or private calendar feed URLs into a bug report.

## 7. Record your result

Copy this table for each test run:

| Item | Value |
| --- | --- |
| Date and deployment/version | |
| Production or local simulation | |
| Admin/bot and contributor accounts | |
| Test repository and issue/PR links | |
| Actual Rules settings | |
| Cases passed | |
| Cases failed or blocked | |
| Error references and observations | |

The main journey passes when a contributor can sign in, bid, win, give an update, open a linked PR, and finish it, with matching state in ClaimBot and GitHub. Confirm both timed automation and error recovery separately; a successful manual routine does not prove the background timer is running.
