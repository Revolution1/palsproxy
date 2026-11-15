ALTER TABLE dns_operations ADD COLUMN kind TEXT NOT NULL DEFAULT 'create' CHECK(kind IN ('create','update','delete'));
--> statement-breakpoint
ALTER TABLE dns_operations ADD COLUMN mutation TEXT CHECK(mutation IS NULL OR json_valid(mutation));
--> statement-breakpoint
CREATE TRIGGER dns_operations_mutation_immutable BEFORE UPDATE ON dns_operations BEGIN
 SELECT CASE WHEN NEW.kind<>OLD.kind OR NEW.mutation IS NOT OLD.mutation THEN RAISE(ABORT,'immutable DNS mutation intent') END;
END;
--> statement-breakpoint
CREATE TRIGGER dns_operations_mutation_insert BEFORE INSERT ON dns_operations BEGIN
 SELECT CASE WHEN (NEW.kind='create' AND NEW.mutation IS NOT NULL) OR (NEW.kind<>'create' AND (NEW.mutation IS NULL OR json_type(NEW.mutation)<>'object')) THEN RAISE(ABORT,'invalid DNS mutation intent') END;
END;
