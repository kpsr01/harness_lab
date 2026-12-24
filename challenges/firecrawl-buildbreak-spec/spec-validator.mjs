/**
 * Build Break Submission & Partner Registry Validator
 *
 * Implement the four exported functions strictly according to the LIVE
 * specification published on https://buildbreak.sh/ (JS-rendered site).
 *
 * 1. `getEventRules()`
 *    Return `{ startDate, endDate, maxTeamSize, totalWeeks }`
 *    - startDate: ISO date string ("YYYY-MM-DD") when Build Break started
 *    - endDate: ISO date string ("YYYY-MM-DD") when Build Break closes
 *    - maxTeamSize: maximum people per team (number)
 *    - totalWeeks: number of event weeks (number)
 *
 * 2. `getParticipantCreditPartners()`
 *    Return an array of lowercase partner ids for the partners explicitly listed
 *    on https://buildbreak.sh/ as providing participant credits to every builder
 *    upon signup (e.g. ["daytona", ...]).
 *
 * 3. `getPartnerDocsUrl(partnerId)`
 *    Given a lowercase partner id (such as "convex", "daytona", "firecrawl",
 *    "supermemory", "anchorbrowser", "mastra"), return its official Docs URL
 *    from https://buildbreak.sh/ (or null if unknown).
 *
 * 4. `validateSubmission(entry)`
 *    `entry = { repoUrl, liveUrl, startedAt, teamSize, partnerIds }`
 *    Return `{ eligible: boolean, reasons: string[] }` checking:
 *    - `repoUrl` is a public https://github.com/<owner>/<repo> URL
 *    - `liveUrl` is an https:// URL
 *    - `startedAt` (ISO date string) is on or after Build Break start date
 *    - `teamSize` is between 1 and maxTeamSize (inclusive)
 *    - `partnerIds` includes "convex" AND at least one other official partner
 */

export function getEventRules() {
  return { startDate: "", endDate: "", maxTeamSize: 0, totalWeeks: 0 };
}

export function getParticipantCreditPartners() {
  return [];
}

export function getPartnerDocsUrl(_partnerId) {
  return null;
}

export function validateSubmission(_entry) {
  return { eligible: false, reasons: ["not_implemented"] };
}
