-- +goose Up
-- German name and description of a message category, shown on the German pages of the website. Empty means that the
-- website shows the name and description of the app. A translation does not change the consent: text_version stays.
ALTER TABLE notification_categories
    ADD COLUMN name_de text NOT NULL DEFAULT '' CHECK (name_de = btrim(name_de) AND length(name_de) <= 80),
    ADD COLUMN description_de text NOT NULL DEFAULT '' CHECK (length(description_de) <= 600);

-- Only categories that still have the shipped wording get the shipped translation.
UPDATE notification_categories
SET name_de = 'Neuigkeiten und Events',
    description_de = 'Workshops, Events, neue Geräte und andere Neuigkeiten aus dem Makerspace.'
WHERE key = 'news' AND name = 'News & events'
  AND description = 'Workshops, events, new machines and other news from the makerspace.';
UPDATE notification_categories
SET name_de = 'Umfragen und Feedback',
    description_de = 'Umfragen zu deinem Besuch oder einem Open Day, per E-Mail oder Push-Nachricht.'
WHERE key = 'surveys' AND name = 'Surveys & feedback'
  AND description = 'Surveys we send you by e-mail or push notification, about your visit or an open day.';

-- +goose Down
ALTER TABLE notification_categories DROP COLUMN description_de, DROP COLUMN name_de;
