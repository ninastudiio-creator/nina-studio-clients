-- Album leads: snooze until a date (hidden from the board, follow-ups and agent alerts until then).
alter table leads add column if not exists snooze_until date, add column if not exists snooze_note text;
