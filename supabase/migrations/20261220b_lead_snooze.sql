-- Website leads: snooze a lead until a date (hidden from the open list, not late, returns by itself).
alter table projects add column if not exists snooze_until date, add column if not exists snooze_note text;
