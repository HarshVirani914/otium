// The shapes the CV commands pass between them: the language and the job posting's front matter.
// Owns no behaviour.

export type Lang = "en" | "de";

export interface JobPosting {
  company: string;
  role: string;
  url?: string;
  company_website?: string;
  job_id?: string;
  city: string;
  work_mode: "on-site" | "hybrid" | "remote" | "unknown";
  role_type: "werkstudent" | "internship" | "thesis" | "full-time" | "part-time" | "freelance" | "unknown";
  internship_kind?: "mandatory" | "voluntary" | "either" | "unknown";
  hours_per_week?: number;
  start?: string;
  duration_months?: number;
  start_date?: string;
  start_text?: string;
  address?: string;
  posting_language: Lang;
  german_required: string;
  english_required: string;
  cv_lang: Lang;
  cover_letter: boolean;
  send_date?: string;
  must_haves: string[];
  nice_to_haves: string[];
  responsibilities: string[];
  screener: Record<string, unknown>;
  contact?: { name?: string; last_name?: string; gender?: string } | null;
}
