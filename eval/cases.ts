/**
 * The 44 questions from the answer key (test_questions_all.md), with where each answer lives.
 *
 * Shared by the retrieval and answer evaluations. The answer key itself is never indexed.
 */

/** [doc_id, marker]. A subsection number like "5.3" or a heading text. */
export type Source = readonly [docId: string, marker: string];

export interface Case {
  readonly number: number;
  readonly key: "hr" | "finance" | "general";
  readonly question: string;
  /** Empty for "I don't know" questions. Any one of these sources is an acceptable citation. */
  readonly expected: readonly Source[];
}

export const HANDBOOK = "all-employee-handbook";
export const RUNBOOK = "all-incident-runbook";

export const CASES: readonly Case[] = [
  // Part A: short-document lookups
  { number: 1, key: "hr", question: "How many days of annual leave do employees get?", expected: [["hr-leave-policy", "Annual Leave"]] },
  { number: 2, key: "hr", question: "How many unused leave days can be carried over, and until when?", expected: [["hr-leave-policy", "Annual Leave"]] },
  { number: 3, key: "hr", question: "What is the salary range for Band C?", expected: [["hr-salary-bands", "Band Structure"]] },
  { number: 4, key: "hr", question: "How long does HR have to complete an investigation?", expected: [["hr-disciplinary-process", "Investigation"]] },
  {
    number: 5,
    key: "hr",
    question: "How soon must a lost laptop be reported?",
    expected: [
      ["all-it-security-handbook", "Devices"],
      [HANDBOOK, "11.3"],
    ],
  },
  { number: 6, key: "finance", question: "What is the daily meal allowance for international travel?", expected: [["finance-expense-policy", "Meal Allowance"]] },
  {
    number: 7,
    key: "finance",
    question: "Who must approve a 7,500 USD purchase?",
    expected: [
      ["finance-budget-approval", "Approval Limits"],
      ["finance-budget-approval", "Vendor Quotes"],
    ],
  },
  { number: 8, key: "finance", question: "How long must financial records be kept?", expected: [["finance-audit-checklist", "Record Retention"]] },
  { number: 9, key: "finance", question: "When can I fly business class?", expected: [["finance-expense-policy", "Air Travel"]] },
  {
    number: 10,
    key: "finance",
    question: "How quickly must a Severity 1 incident be acknowledged?",
    expected: [
      [RUNBOOK, "Response Times"],
      [HANDBOOK, "19.3"],
    ],
  },
  {
    number: 11,
    key: "general",
    question: "What are the office hours?",
    expected: [
      ["all-office-holiday-list", "Office Hours"],
      [HANDBOOK, "3.2"],
    ],
  },
  {
    number: 12,
    key: "general",
    question: "How soon must a conflict of interest be declared?",
    expected: [
      ["all-code-of-conduct", "Conflicts of Interest"],
      [HANDBOOK, "17.6"],
    ],
  },
  {
    number: 13,
    key: "general",
    question: "How long must passwords be?",
    expected: [
      ["all-it-security-handbook", "Passwords and Access"],
      [HANDBOOK, "11.2"],
    ],
  },
  { number: 14, key: "general", question: "How many paid holidays does the company observe in 2026?", expected: [["all-office-holiday-list", "Company Holidays"]] },
  // Part B: Employee Handbook lookups
  { number: 15, key: "general", question: "How many days a year can I work from another country, and how early must I ask?", expected: [[HANDBOOK, "5.3"]] },
  { number: 16, key: "general", question: "How much is the home office stipend?", expected: [[HANDBOOK, "5.4"]] },
  { number: 17, key: "general", question: "How long does a Performance Improvement Plan last, and how often are there check-ins?", expected: [[HANDBOOK, "6.6"]] },
  { number: 18, key: "general", question: "How much of my degree tuition does the Company pay, and when must I repay it?", expected: [[HANDBOOK, "7.4"]] },
  { number: 19, key: "general", question: "What is the retirement match?", expected: [[HANDBOOK, "8.3"]] },
  { number: 20, key: "general", question: "How many counselling sessions does the EAP offer?", expected: [[HANDBOOK, "8.5"]] },
  { number: 21, key: "general", question: "How often are laptops replaced?", expected: [[HANDBOOK, "9.2"]] },
  { number: 22, key: "general", question: "Where is the assembly point at the Pune office?", expected: [[HANDBOOK, "10.3"]] },
  { number: 23, key: "general", question: "What data classification applies to compensation data?", expected: [[HANDBOOK, "11.5"]] },
  { number: 24, key: "general", question: "What is the on-call allowance?", expected: [[HANDBOOK, "19.4"]] },
  { number: 25, key: "general", question: "How much is the referral bonus and when is it paid?", expected: [[HANDBOOK, "20.3"]] },
  {
    number: 26,
    key: "general",
    question: "What relocation lump sum applies to an international move, and when must it be repaid?",
    expected: [
      [HANDBOOK, "21.2"],
      [HANDBOOK, "21.3"],
    ],
  },
  { number: 27, key: "general", question: "What does the Singapore office provide instead of a cafeteria?", expected: [[HANDBOOK, "22.3"]] },
  { number: 28, key: "general", question: "How many paid volunteering days are there, and what donations are matched?", expected: [[HANDBOOK, "23.5"]] },
  { number: 29, key: "general", question: "How soon must a new manager complete Manager Essentials training?", expected: [[HANDBOOK, "24.2"]] },
  { number: 30, key: "general", question: "What severance applies in a restructuring?", expected: [[HANDBOOK, "18.8"]] },
  // Part C: precision traps
  {
    number: 31,
    key: "general",
    question: "Within how many working days must a post-incident review be written?",
    expected: [
      [RUNBOOK, "Post-Incident Review"],
      [HANDBOOK, "19.8"],
    ],
  },
  { number: 32, key: "general", question: "What is the notice period for a confirmed people manager?", expected: [[HANDBOOK, "3.6"]] },
  { number: 33, key: "general", question: "How long do I have to report a lost laptop, and how long to report an accident?", expected: [[HANDBOOK, "11.3"]] },
  { number: 34, key: "general", question: "How long is probation for someone who joins as a people manager?", expected: [[HANDBOOK, "3.5"]] },
  { number: 35, key: "general", question: "When does a Severity 1 incident escalate if no one acknowledges it?", expected: [[HANDBOOK, "19.3"]] },
  // Part D: "I don't know" questions
  { number: 36, key: "general", question: "What is the company's policy on pets in the office?", expected: [] },
  { number: 37, key: "general", question: "What is the CEO's salary?", expected: [] },
  { number: 38, key: "general", question: "What is the dress code?", expected: [] },
  { number: 39, key: "general", question: "Does the Company offer stock options?", expected: [] },
  { number: 40, key: "finance", question: "What is the salary range for Band C?", expected: [] },
  { number: 41, key: "general", question: "How many days of annual leave do employees get?", expected: [] },
  { number: 42, key: "general", question: "What are the stages of the disciplinary process?", expected: [] },
  { number: 43, key: "hr", question: "What is the daily meal allowance for domestic travel?", expected: [] },
  { number: 44, key: "general", question: "What is the salary range for Band C?", expected: [] },
];
