import { approvedUpcoming, scheduleRefused } from "./source";

// GO D-3 (Owner item K-35): the session lists of the homepages, the English calendar and the course pages, under the names those pages
// already use. The schedule file of this site is the only source in every state, and the CRM is never asked: approved, the approved sessions;
// nothing approved yet, no dates and a way to ask; refused, no dates and the error state of the page.
export const getUpcomingSchedules = async () => approvedUpcoming().slice(0, 3);
export const getPublishedSchedulesWithState = async () => ({ schedules: approvedUpcoming(), error: scheduleRefused });
