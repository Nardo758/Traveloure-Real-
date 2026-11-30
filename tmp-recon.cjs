const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: "postgresql://postgres:postgres@localhost:5432/traveloure" });
  await c.connect();
  const cols = await c.query("select column_name, data_type from information_schema.columns where table_name = $1 order by ordinal_position", ["reconciliation_exceptions"]);
  console.log("exceptions", JSON.stringify(cols.rows));
  await c.end();
})();