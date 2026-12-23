-- NULL stands for the bundled baseline. Keep one rollback point per site.
CREATE TABLE routing_rules (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL CHECK(revision>0),
  active_rules TEXT CHECK(active_rules IS NULL OR json_valid(active_rules)),
  previous_rules TEXT CHECK(previous_rules IS NULL OR json_valid(previous_rules))
);
INSERT INTO routing_rules(id,revision) VALUES(1,1);
