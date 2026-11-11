// Your calendar: every deadline, check in, round and break, by month.
import { CalendarView } from "@/components/calendar/CalendarView";
import { PageHeader } from "@/components/ui/primitives";
import { calendar } from "@/server/me";
import { requireSession, siteOrigin } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar" };

export default async function CalendarPage() {
  const me = await requireSession();
  const data = await calendar(me.login);
  data.feed_path = `${await siteOrigin()}${data.feed_path}`;
  return (
    <div>
      <PageHeader
        title="Calendar"
        description="Your deadlines, the agent's check ins, rounds you bid on or watch, and your breaks. Hover an event for the details."
      />
      <CalendarView calendar={data} />
    </div>
  );
}
