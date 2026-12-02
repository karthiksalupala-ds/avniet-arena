-- ==============================================================
-- AVNIET ARENA — COGNITIVE ASSESSMENT ENGINE SCHEMA
-- Safe, incremental migration extending existing exams/submissions
-- ==============================================================

-- 1. Centralized Game Registry
CREATE TABLE IF NOT EXISTS public.game_registry (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cognitive_skill TEXT NOT NULL,
  supported_difficulties TEXT[] NOT NULL DEFAULT ARRAY['Easy', 'Medium', 'Hard'],
  scoring_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  time_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  analytics_metrics TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Exam-Level Cognitive Game Configuration
CREATE TABLE IF NOT EXISTS public.exam_game_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES public.game_registry(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL CHECK (mode IN ('adaptive', 'fixed')) DEFAULT 'adaptive',
  starting_difficulty TEXT NOT NULL CHECK (starting_difficulty IN ('Easy', 'Medium', 'Hard')) DEFAULT 'Easy',
  min_difficulty TEXT NOT NULL CHECK (min_difficulty IN ('Easy', 'Medium', 'Hard')) DEFAULT 'Easy',
  max_difficulty TEXT NOT NULL CHECK (max_difficulty IN ('Easy', 'Medium', 'Hard')) DEFAULT 'Hard',
  consecutive_correct_threshold INTEGER NOT NULL DEFAULT 2 CHECK (consecutive_correct_threshold >= 1),
  consecutive_wrong_threshold INTEGER NOT NULL DEFAULT 2 CHECK (consecutive_wrong_threshold >= 1),
  duration_seconds INTEGER NOT NULL DEFAULT 120 CHECK (duration_seconds >= 30),
  max_questions INTEGER NOT NULL DEFAULT 25 CHECK (max_questions >= 1),
  scoring_override JSONB DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exam_id, game_id)
);

-- 3. Server-Side Validated Question Bank (Answer keys never exposed to clients)
CREATE TABLE IF NOT EXISTS public.game_questions (
  question_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES public.game_registry(id) ON DELETE CASCADE,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  prompt_payload JSONB NOT NULL,
  solution_hash TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_game_questions_game_diff ON public.game_questions(game_id, difficulty);

-- 4. Candidate Game Sessions (Supports refresh/network recovery)
CREATE TABLE IF NOT EXISTS public.game_sessions (
  session_id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES public.game_registry(id),
  candidate_roll TEXT NOT NULL,
  branch TEXT DEFAULT 'CSE',
  batch TEXT DEFAULT '2028',
  status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'EXPIRED')) DEFAULT 'IN_PROGRESS',
  duration_seconds INTEGER NOT NULL,
  max_questions INTEGER NOT NULL,
  risk_signals JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_game_sessions_exam_roll ON public.game_sessions(exam_id, candidate_roll);

-- 5. Per-Question Attempt History
CREATE TABLE IF NOT EXISTS public.game_attempts (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES public.game_sessions(session_id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  candidate_answer TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL,
  response_time_ms INTEGER NOT NULL CHECK (response_time_ms >= 0),
  points_delta NUMERIC(8,2) NOT NULL DEFAULT 0,
  difficulty_transition TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, question_id)
);

-- 6. Adaptive Difficulty State
CREATE TABLE IF NOT EXISTS public.adaptive_state (
  session_id TEXT PRIMARY KEY REFERENCES public.game_sessions(session_id) ON DELETE CASCADE,
  current_difficulty TEXT NOT NULL CHECK (current_difficulty IN ('Easy', 'Medium', 'Hard')),
  highest_difficulty_achieved TEXT NOT NULL CHECK (highest_difficulty_achieved IN ('Easy', 'Medium', 'Hard')),
  consecutive_correct INTEGER NOT NULL DEFAULT 0,
  consecutive_wrong INTEGER NOT NULL DEFAULT 0,
  ability_estimate NUMERIC(6,3) NOT NULL DEFAULT 0.500,
  transitions JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Final Candidate Game Results (Prevents duplicate submissions per exam+candidate)
CREATE TABLE IF NOT EXISTS public.candidate_game_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id TEXT NOT NULL UNIQUE REFERENCES public.game_sessions(session_id) ON DELETE CASCADE,
  exam_id TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES public.game_registry(id),
  candidate_roll TEXT NOT NULL,
  total_score NUMERIC(10,2) NOT NULL DEFAULT 0,
  raw_correct INTEGER NOT NULL DEFAULT 0,
  raw_incorrect INTEGER NOT NULL DEFAULT 0,
  total_attempts INTEGER NOT NULL DEFAULT 0,
  accuracy_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  avg_response_time_ms INTEGER NOT NULL DEFAULT 0,
  highest_difficulty_achieved TEXT NOT NULL,
  difficulty_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  completion_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  risk_signals_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exam_id, candidate_roll)
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.game_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_game_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.adaptive_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_game_results ENABLE ROW LEVEL SECURITY;

-- Public read only for non-sensitive registry metadata; server service role handles writes & answer validation
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'game_registry' AND policyname = 'Public read game_registry'
  ) THEN
    CREATE POLICY "Public read game_registry" ON public.game_registry FOR SELECT USING (true);
  END IF;
END $$;
