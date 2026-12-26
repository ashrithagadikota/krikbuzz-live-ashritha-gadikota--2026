CREATE TABLE IF NOT EXISTS ai_calls (id TEXT PRIMARY KEY, day TEXT NOT NULL, minute INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'reserved', created INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_calls_day_kind ON ai_calls(day,kind);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_calls_minute ON ai_calls(minute);
