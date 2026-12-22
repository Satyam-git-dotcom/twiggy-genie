CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE sessions(digest TEXT PRIMARY KEY, owner TEXT REFERENCES users(id), expires INTEGER NOT NULL);
