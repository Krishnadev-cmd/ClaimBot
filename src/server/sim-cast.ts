// The simulator's pretend repository and people. Its own file so that runtime.ts,
// queries.ts, sim.ts and auth.ts can all use it without importing each other.

export const SIM_REPO = "harborbooks/ledger";
export const SIM_PEOPLE = ["ann", "ben", "cara", "dev", "eli"];
export const SIM_OUTSIDER = "zed"; // not a collaborator, for CLAIMERS=collaborators

/** The test users you can sign in as in development. `maintainer` is the admin
 *  (ADMIN_LOGINS defaults to it in development). */
export const DEV_USERS: { login: string; name: string; blurb: string }[] = [
  { login: "maintainer", name: "Maintainer", blurb: "Admin: runs the board, sees every control" },
  { login: "ann", name: "Ann", blurb: "Reliable, a strong record" },
  { login: "ben", name: "Ben", blurb: "Promises fast, delivers late" },
  { login: "cara", name: "Cara", blurb: "Assigned before ClaimBot arrived" },
  { login: "dev", name: "Dev", blurb: "Holds an issue in progress" },
  { login: "eli", name: "Eli", blurb: "Finished an issue on time" },
  { login: "zed", name: "Zed", blurb: "Not a collaborator" },
];
