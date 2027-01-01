-- Physics A-Level System — Cloudflare D1 Schema (SQLite)
-- Mirrors Google Sheets tabs 1:1 while combining custom Source_Sheet rows cleanly with source_sheet column.

CREATE TABLE IF NOT EXISTS exam_sets (
  set_id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  year_be TEXT NOT NULL DEFAULT '',
  grade_level TEXT NOT NULL DEFAULT '',
  term TEXT NOT NULL DEFAULT '',
  duration_minutes REAL NOT NULL DEFAULT 90,
  mc_points REAL NOT NULL DEFAULT 3,
  num_points REAL NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'OPEN',
  sort_order INTEGER NOT NULL DEFAULT 100,
  question_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  sample_count INTEGER NOT NULL DEFAULT 0,
  pass_score_percent REAL NOT NULL DEFAULT 0,
  source_sheet TEXT NOT NULL DEFAULT 'Questions_Bank'
);

CREATE TABLE IF NOT EXISTS questions (
  question_id TEXT PRIMARY KEY,
  year_be TEXT NOT NULL DEFAULT '',
  curriculum TEXT NOT NULL DEFAULT 'NEW',
  in_2560_scope INTEGER NOT NULL DEFAULT 1,
  question_type TEXT NOT NULL DEFAULT 'MC',
  group_no INTEGER NOT NULL DEFAULT 1,
  chapter_no INTEGER NOT NULL DEFAULT 1,
  chapter_name TEXT NOT NULL DEFAULT '',
  question_text TEXT NOT NULL DEFAULT '',
  question_image_url TEXT NOT NULL DEFAULT '',
  choice_1 TEXT NOT NULL DEFAULT '',
  choice_2 TEXT NOT NULL DEFAULT '',
  choice_3 TEXT NOT NULL DEFAULT '',
  choice_4 TEXT NOT NULL DEFAULT '',
  choice_5 TEXT NOT NULL DEFAULT '',
  correct_answer TEXT NOT NULL DEFAULT '',
  solution_drive_id TEXT NOT NULL DEFAULT '',
  solution_note TEXT NOT NULL DEFAULT '',
  set_id TEXT NOT NULL DEFAULT '',
  question_order INTEGER NOT NULL DEFAULT 1,
  points REAL NOT NULL DEFAULT 0,
  choice_1_image TEXT NOT NULL DEFAULT '',
  choice_2_image TEXT NOT NULL DEFAULT '',
  choice_3_image TEXT NOT NULL DEFAULT '',
  choice_4_image TEXT NOT NULL DEFAULT '',
  choice_5_image TEXT NOT NULL DEFAULT '',
  solution_video_url TEXT NOT NULL DEFAULT '',
  answer_labels TEXT NOT NULL DEFAULT '',
  source_sheet TEXT NOT NULL DEFAULT 'Questions_Bank',
  sort_index INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_questions_set_id ON questions(set_id, question_order, sort_index);
CREATE INDEX IF NOT EXISTS idx_questions_sheet ON questions(source_sheet, sort_index);
CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions(chapter_no);
CREATE INDEX IF NOT EXISTS idx_questions_year ON questions(year_be);

CREATE TABLE IF NOT EXISTS students_profile (
  gmail TEXT PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  school TEXT NOT NULL DEFAULT '',
  grade_level TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  line_id TEXT NOT NULL DEFAULT '',
  registered_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  total_attempts INTEGER NOT NULL DEFAULT 0,
  highest_score REAL NOT NULL DEFAULT 0,
  average_score REAL NOT NULL DEFAULT 0,
  student_id TEXT NOT NULL DEFAULT '',
  room TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  attempt_id TEXT PRIMARY KEY,
  gmail TEXT NOT NULL DEFAULT '',
  student_fullname TEXT NOT NULL DEFAULT '',
  exam_set_id TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  duration_display TEXT NOT NULL DEFAULT '',
  mc_score REAL NOT NULL DEFAULT 0,
  num_score REAL NOT NULL DEFAULT 0,
  total_score REAL NOT NULL DEFAULT 0,
  weak_chapters TEXT NOT NULL DEFAULT '',
  question_ids_json TEXT NOT NULL DEFAULT '[]',
  max_score REAL NOT NULL DEFAULT 0,
  score_percent REAL NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT '',
  draft_state_json TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_attempts_gmail ON exam_attempts(gmail);
CREATE INDEX IF NOT EXISTS idx_attempts_set ON exam_attempts(exam_set_id);
CREATE INDEX IF NOT EXISTS idx_attempts_status ON exam_attempts(status);
CREATE INDEX IF NOT EXISTS idx_attempts_started ON exam_attempts(started_at);

CREATE TABLE IF NOT EXISTS answer_logs (
  log_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL DEFAULT '',
  gmail TEXT NOT NULL DEFAULT '',
  seq_no INTEGER NOT NULL DEFAULT 0,
  question_id TEXT NOT NULL DEFAULT '',
  year_be TEXT NOT NULL DEFAULT '',
  chapter_no INTEGER NOT NULL DEFAULT 0,
  chapter_name TEXT NOT NULL DEFAULT '',
  student_answer TEXT NOT NULL DEFAULT '',
  correct_answer TEXT NOT NULL DEFAULT '',
  is_correct INTEGER NOT NULL DEFAULT 0,
  score_earned REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_logs_attempt ON answer_logs(attempt_id, seq_no);
CREATE INDEX IF NOT EXISTS idx_logs_qid ON answer_logs(question_id);
CREATE INDEX IF NOT EXISTS idx_logs_gmail ON answer_logs(gmail);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS question_reports (
  report_id TEXT PRIMARY KEY,
  reported_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN',
  student_email TEXT NOT NULL DEFAULT '',
  student_name TEXT NOT NULL DEFAULT '',
  set_id TEXT NOT NULL DEFAULT '',
  set_title TEXT NOT NULL DEFAULT '',
  question_id TEXT NOT NULL DEFAULT '',
  question_order TEXT NOT NULL DEFAULT '',
  source_view TEXT NOT NULL DEFAULT 'EXAM',
  issue_type TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  resolved_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON question_reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_at ON question_reports(reported_at);

CREATE TABLE IF NOT EXISTS blueprint_config (
  chapter_no INTEGER PRIMARY KEY,
  group_no INTEGER NOT NULL DEFAULT 1,
  group_name TEXT NOT NULL DEFAULT '',
  chapter_name TEXT NOT NULL DEFAULT '',
  quota_standard INTEGER NOT NULL DEFAULT 0,
  quota_mixed_extra_old INTEGER NOT NULL DEFAULT 0,
  total_in_bank INTEGER NOT NULL DEFAULT 0,
  mc_in_bank INTEGER NOT NULL DEFAULT 0,
  num_in_bank INTEGER NOT NULL DEFAULT 0
);
