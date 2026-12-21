-- Associates (joining another dentist's practice) were removed on 21 Dec 2026: a dentist works at another
-- clinic by renting a chair there. Only the owners' own links (OWNED) stay.
DELETE FROM "dentist_locations" WHERE "source" <> 'OWNED';
