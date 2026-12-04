import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function cohortTestDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec(readFileSync(new URL("../drizzle/0000_cohorts.sql", import.meta.url), "utf8"));
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        bind(...values) {
          const args = sql.includes("?1") ? [Object.fromEntries(values.map((value, i) => ["?" + (i + 1), value]))] : values;
          return {
            async first() { return statement.get(...args) ?? null; },
            async all() { return { results: statement.all(...args) }; },
            async run() { return statement.run(...args); },
          };
        },
      };
    },
    close() { database.close(); },
  };
}
