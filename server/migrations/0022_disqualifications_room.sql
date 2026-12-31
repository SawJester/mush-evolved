-- A game's disqualifications for the staff game page (#663), reversed ones included. The two unique indexes on room_id
-- cover only active rows, so without this the page reads the whole table.
CREATE INDEX disqualifications_room ON disqualifications (room_id);
