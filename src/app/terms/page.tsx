import { LegalPage } from "@/components/home/LegalPage";

export const metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms" updated="8 November 2026">
      <p>
        ClaimBot helps maintainers share out GitHub issues. These terms describe how a copy of ClaimBot behaves; the maintainers who run it
        may add their own rules for their project.
      </p>
      <h2>Offers and assignments</h2>
      <p>
        A <strong>/claim</strong> comment is an offer, not a contract. Winning a round assigns you the issue on GitHub. The project&apos;s
        maintainers can change or end any assignment at any time.
      </p>
      <h2>Check ins and release</h2>
      <p>
        While you hold an issue, ClaimBot asks how it is going. If you do not answer in time, the issue is released and opened to others.
        Your trust score reflects how assignments end; it is shown publicly on the contributors page.
      </p>
      <h2>Your account</h2>
      <p>
        Sign in only with your own GitHub account. Admins who connect GitHub give ClaimBot permission to comment, assign, label and manage
        webhooks on the repositories they switch on, and can withdraw it from the admin page.
      </p>
      <h2>No warranty</h2>
      <p>ClaimBot is provided as is. The people who run this copy decide how it is used on their repositories.</p>
    </LegalPage>
  );
}
