CREATE TABLE IF NOT EXISTS account_events (
 id INTEGER PRIMARY KEY,
 owner TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('signup','login','logout')),
 occurred INTEGER NOT NULL
);
