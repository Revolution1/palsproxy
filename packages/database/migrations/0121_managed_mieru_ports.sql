-- Preserve single-port listeners while reserving complete managed Mieru ranges.
ALTER TABLE node_listeners ADD COLUMN port_end INTEGER CHECK(port_end IS NULL OR (port_end >= port AND port_end <= 65535));
UPDATE node_listeners SET port_end = port;
