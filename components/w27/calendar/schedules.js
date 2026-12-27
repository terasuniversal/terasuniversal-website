import * as crm from "../../../lib/public-content";
import { approvedUpcoming, scheduleRefused } from "./source";

// GO D-2: the session lists of the homepages, the English calendar and the course pages, under the names those pages already use. Once a
// schedule is approved for this site it is the only source and the CRM is not asked; until then they are the lists of lib/public-content.ts,
// unchanged. GO D-2A: a refused schedule is an empty list with the error state of the page, and the CRM is not asked either.
export const getUpcomingSchedules = async () => approvedUpcoming()?.slice(0, 3) ?? crm.getUpcomingSchedules();
export async function getPublishedSchedulesWithState() {
  const schedules = approvedUpcoming();
  return schedules ? { schedules, error: scheduleRefused } : crm.getPublishedSchedulesWithState();
}
