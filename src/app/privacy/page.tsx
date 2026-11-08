import { LegalPage } from "@/components/home/LegalPage";

export const metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="8 November 2026">
      <p>
        ClaimBot is software you run yourself. Whoever operates this copy is responsible for the data in it. This page describes what the
        software stores, so you can judge that.
      </p>
      <h2>What is stored</h2>
      <p>
        <strong>For contributors:</strong> your GitHub login, name and avatar address when you sign in, the offers you make on issues, the
        replies you write to the agent, and your trust history.
      </p>
      <p>
        <strong>For admins who connect GitHub:</strong> a GitHub access token, encrypted with AES 256 GCM using a key derived from the
        server&apos;s session secret. It never leaves the server and is never shown in the dashboard.
      </p>
      <h2>Where it goes</h2>
      <p>
        Everything stays in the database this copy of ClaimBot is configured to use. When the AI agent is turned on, the text of a
        holder&apos;s reply is sent to the operator&apos;s Azure OpenAI deployment to be understood. Nothing is sold or shared for
        advertising.
      </p>
      <h2>Cookies</h2>
      <p>
        One signed session cookie keeps you signed in for seven days. Your theme choice is kept in your own browser. There is no tracking.
      </p>
      <h2>Removing your data</h2>
      <p>Ask the maintainers who run this copy. An admin can remove the GitHub connection at any time from the admin page.</p>
    </LegalPage>
  );
}
