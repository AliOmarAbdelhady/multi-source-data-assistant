from datetime import date

import pytest

from assistant import config
from assistant.tools.sql_tool import execute_sql, open_orders, query_sql


@pytest.fixture
def db():
    with open_orders() as connection:
        yield connection


@pytest.mark.parametrize("statement", [
    "DROP TABLE orders", "INSERT INTO orders DEFAULT VALUES", "COPY orders TO 'out.csv'",
    "ATTACH ':memory:' AS other", "PRAGMA version", "SET enable_external_access=true",
    "SELECT 1; SELECT 2", "SELECT missing FROM orders", "SELECT FROM",
    f"SELECT * FROM read_csv('{config.ORDERS_CSV}')",
    f"SELECT * FROM read_text('{config.ORDERS_CSV}')",
    f"SELECT * FROM '{config.ORDERS_CSV}'",
])
def test_refused_or_invalid(db, statement):
    result = execute_sql(db, statement)
    assert result["error"] and not result["rows"]
    assert db.execute("SELECT count(*) FROM orders").fetchone() == (1500,)


def test_results(db):
    assert db.execute("SELECT current_setting('enable_external_access'), current_setting('lock_configuration')").fetchone() == (False, True)
    result = execute_sql(db, "WITH items AS (SELECT * FROM orders) SELECT order_id FROM items")
    assert result["row_count"] == 1500 and len(result["rows"]) == 50
    assert result["columns"] == ["order_id"]
    empty = execute_sql(db, "SELECT * FROM orders WHERE false")
    assert empty["error"] is None and empty["row_count"] == 0 and not empty["rows"]


def test_sql_prompt(fake):
    llm = fake("SELECT count(*) FROM orders")
    assert query_sql(llm, "Count orders")["rows"] == [(1500,)]
    prompt, data, schema = llm.call_args.args
    assert "quantity * unit_price" in prompt and schema is None
    assert data["question"] == "Count orders"
    assert data["schema"]["columns"]["order_date"] == "DATE"
    assert "PayPal" in data["schema"]["values"]["payment_method"]
    assert data["schema"]["date_range"] == (date(2025, 1, 1), date(2025, 12, 31))
