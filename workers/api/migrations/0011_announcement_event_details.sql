-- Store only explicitly extracted fields from official tournament/event pages.
ALTER TABLE announcements ADD COLUMN event_details TEXT;
