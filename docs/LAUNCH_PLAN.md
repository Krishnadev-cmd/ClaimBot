# ClaimBot: launch plan for open-source maintainers

Planning date: 14 November 2026. These are proposed experiments and targets, not market
research findings or claims about existing customers.

## Positioning

Lead with the maintainer's problem: **"Keep claimed issues moving without manually chasing contributors."**
The core product is the loop from issue -> reliable contributor commitment -> check-in
-> PR or a clearly reopened issue. AI model names, leaderboard scores, and traffic are
secondary to whether maintainers save work and contributors receive fair treatment.

Start with active projects that accept outside contributions, have issues waiting on
contributors, and have a maintainer willing to try automation on a few issues. Validate
the audience through conversations; do not assume repository stars predict demand.

## Phase 1: validate the problem before promotion

Interview 10 maintainers who already receive external contributions. Ask for examples
from their own workflow rather than asking whether they like the idea:

1. Which recently claimed issue went quiet? What happened afterward?
2. Who follows up, and how much time does that take in a typical week?
3. How do you choose between multiple interested contributors?
4. Which actions could a bot perform automatically, and which require approval?
5. What would prevent you from installing a GitHub App?
6. What evidence after two weeks would make the tool worth keeping?

Record their words, current workaround, approximate effort, and willingness to run a
small pilot. Change the product if the dominant problem is something else. Do not build
billing or run paid ads before repeat use is demonstrated.

## Phase 2: run a supervised pilot

Recruit 3-5 maintainers, one repository each. This is a learning target, not a capacity
claim. Respect the boundaries in [the readiness assessment](PRODUCTION_READINESS.md):
the current version needs separate deployments for unrelated maintainer groups, or the
shared-service blockers must be fixed first. Restrict initial data to approved public repos.

For each pilot:

1. Help the maintainer connect a sandbox or low-risk repository.
2. Agree on 2-5 issues suitable for testing and explain the labels, deadlines, and replies.
3. Let contributors know how ClaimBot works before scoring or releasing their claims.
4. Let the maintainer decide how automated the workflow should be. Maintainer-approval
   controls and observe-only mode are proposed features, not existing UI capabilities.
5. Review outcomes together after one week and two weeks. Keep a direct support channel
   agreed with the maintainer; do not automatically message users without their consent.
6. Remove access/webhooks if they stop the trial and verify cleanup.

Use real timings and compare similar issues with the project's recent baseline. Avoid
claiming that ClaimBot improved merge rates from a handful of unrelated examples.

## Phase 3: make onboarding self-service

Before inviting arbitrary users into one hosted deployment, finish installation-based
ownership, repository isolation, durable jobs, and the staging gates in the readiness report.

The intended onboarding flow is:

```text
Understand the benefit -> Install GitHub App on selected repositories
-> choose repository rules -> run a test issue -> see the first successful assignment
```

GitHub recommends Apps for finer repository access and installation-based permissions:
[official comparison](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps).
The existing OAuth admin connection is not yet this self-service installation flow.

The product should explain:

- Exactly which repositories it can access and why each permission is needed.
- What it will post, when it checks in, how to pause/remove it, and how to get help.
- How deadlines, extensions, away mode, and trust work, including how mistakes are corrected.
- That the current dashboard mirrors offers and replies to GitHub; do not market it as private sealed bidding.
- Which actions succeeded on GitHub and which are waiting for retry, after outbox visibility is implemented.

Keep the first-run checklist short: repository selected, webhook verified, first issue
labelled, first offer recorded, first assignment successful.

## Phase 4: grow through evidence

Use these as small acquisition experiments, not mass outreach:

| Channel | Concrete experiment | Measure |
| --- | --- | --- |
| Direct maintainer conversations | Personally invite maintainers whose workflow you have understood; offer guided setup. | Qualified conversations -> pilot starts -> retained repos. |
| Existing pilot users | Ask permission to publish one before/after story with actual issue links and outcomes. | Interested maintainers who activate, not post impressions. |
| Project README/demo | Show a short demo of claim -> check-in -> PR and link a sandbox walkthrough. | Visitors -> installation -> first managed issue. |
| Relevant communities | Share a useful write-up about handling abandoned claims where the community permits it; disclose that you built the tool. | Activated and retained repositories from each source. |
| GitHub App listing | After self-service installation is reliable, make the app easy to discover and evaluate. | Installations that process a real issue within seven days. |
| Maintainer referrals | Ask a satisfied pilot maintainer to introduce another project with the same problem. | Referred repositories still active after four weeks. |

Do not spam issues, add promotional comments to other projects, or buy traffic to a flow
that still fails setup. Contributor growth should follow maintainer adoption: contributors
encounter the bot on issues they already care about.

## Measure useful adoption

Define an **activated repository** as one that completes installation, starts a managed
issue, receives an eligible offer, and successfully assigns a contributor on GitHub.

Define a **retained repository** as an activated repository with meaningful continued
usage, such as another managed issue or contributor update during weeks two through four.
Adjust the time window for projects with low contribution volume.

Suggested events to implement (not currently tracked as a full analytics funnel):

| Event | Purpose |
| --- | --- |
| Installation started/completed/removed | Setup drop-off and churn. |
| Repository enabled and webhook verified | Successful configuration. |
| First managed issue and first bid | Early usefulness. |
| Assignment sent and confirmed | Real GitHub success, not just local state change. |
| Check-in answered, issue reopened, PR opened/merged | Whether the core workflow helps. |
| Authentication failure, job retry/exhausted, processing delay | Reliability costs that block adoption. |

Track weekly activated repos, week-two/week-four retention, time to first useful outcome,
setup failure rate, check-in response rate, and maintainer-reported follow-up time. Avoid
collecting tokens, cookies, private source code, or unnecessary comment text in analytics.

Proposed decision gates:

- At least 3 pilot maintainers voluntarily continue after two weeks.
- Every pilot can complete the basic journey without you modifying the database.
- No unexplained lost event or incorrect assignment remains unresolved.
- Maintainers can describe the value in their own words and would recommend it to a peer.

If these do not hold, fix the workflow or positioning before widening acquisition.

## Pricing and product scope

Start with a free, bounded pilot. After repeated use, ask maintainers what they would
pay for and what budget actually exists. Public open-source projects may be price-sensitive;
private organizations may value audit trails, workflow controls, and team support later.
Treat that as a hypothesis to validate, not a reason to add enterprise features now.

Prioritize reliable installation, transparent actions, pause/remove controls, and recovery
over more AI features. Add real-time push updates only if users find the existing polling
delay disruptive. Capacity work should follow measured bottlenecks, not a guessed user count.

## Your next actions

1. Deploy the verified fixes and finish the sandbox GitHub walkthrough.
2. Complete the pilot operational checks: continuously running worker, monitoring,
   backups, and recovery procedure.
3. Talk to 10 maintainers while building the durable processing and installation boundaries.
4. Run the small pilot within the supported deployment boundary.
5. Open self-service installation and broader promotion only after the isolation and
   reliability gates pass.
