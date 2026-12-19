"""Query a fresh in-memory DuckDB table with a single parsed statement."""

from typing import TypedDict

import duckdb

from assistant import config, prompts
from assistant.llm import LLM


class SQLResult(TypedDict):
    sql: str
    columns: list[str]
    rows: list[tuple]
    row_count: int
    error: str | None


def open_orders() -> duckdb.DuckDBPyConnection:
    db = duckdb.connect(":memory:")
    db.execute("CREATE TABLE orders AS SELECT * FROM read_csv(?, types={'unit_price':'DECIMAL(12,2)'})",
               [str(config.ORDERS_CSV)])
    db.execute("SET enable_external_access = false")
    db.execute("SET lock_configuration = true")
    return db


def describe(db: duckdb.DuckDBPyConnection) -> dict:
    columns = {name: kind for name, kind, *_ in db.execute("DESCRIBE orders").fetchall()}
    values = {}
    for name in ("category", "product", "order_status", "payment_method"):
        values[name] = [row[0] for row in db.execute(f"SELECT DISTINCT {name} FROM orders ORDER BY 1").fetchall()]
    dates = db.execute("SELECT min(order_date), max(order_date) FROM orders").fetchone()
    return {"columns": columns, "values": values, "date_range": dates}


def execute_sql(db: duckdb.DuckDBPyConnection, sql: str) -> SQLResult:
    result = SQLResult(sql=sql, columns=[], rows=[], row_count=0, error=None)
    try:
        statements = db.extract_statements(sql)
        if len(statements) != 1 or statements[0].type != duckdb.StatementType.SELECT:
            raise ValueError("Expected exactly one read-only SELECT.")
        cursor = db.execute(statements[0])
        result["columns"] = [column[0] for column in cursor.description]
        result["rows"] = cursor.fetchmany(config.SQL_ROW_LIMIT)
        result["row_count"] = len(result["rows"])
        while batch := cursor.fetchmany(1024):
            result["row_count"] += len(batch)
    except (duckdb.Error, ValueError) as error:
        result["error"] = str(error)
    return result


def query_sql(llm: LLM, question: str, previous: SQLResult | None = None,
              feedback: str = "") -> SQLResult:
    with open_orders() as db:
        data = {"question": question, "schema": describe(db)}
        if previous is not None:
            data.update(previous=previous, feedback=feedback)
        sql = llm(prompts.SQL, data, None)
        return execute_sql(db, sql)
