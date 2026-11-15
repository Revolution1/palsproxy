ALTER TABLE machines ADD COLUMN record TEXT NOT NULL DEFAULT '{"monthly_cost":null,"currency":"CNY","monthly_traffic_gb":null,"notes":""}' CHECK(json_valid(record));
