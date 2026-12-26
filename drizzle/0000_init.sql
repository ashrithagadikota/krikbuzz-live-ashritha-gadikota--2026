CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('fan','admin')), created INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS balls (seq INTEGER PRIMARY KEY, innings INTEGER NOT NULL, over_no INTEGER NOT NULL, created INTEGER NOT NULL, payload TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS balls_over_idx ON balls(innings,over_no);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS predictions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), innings INTEGER NOT NULL, over_no INTEGER NOT NULL, bucket TEXT NOT NULL, points INTEGER, actual TEXT, created INTEGER NOT NULL, UNIQUE(user_id, innings, over_no));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_user_time ON chat(user_id,created);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS commentary (seq INTEGER PRIMARY KEY REFERENCES balls(seq), text TEXT NOT NULL);
