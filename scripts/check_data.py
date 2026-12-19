"""Validate NovaCart documents and orders against docs/DATA_PLAN.md."""

import csv
import re
import sys
from collections import Counter
from collections.abc import Iterable
from datetime import date
from decimal import Decimal
from pathlib import Path

from pypdf import PageObject, PdfReader

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from assistant.config import DATA_DIR, DOCUMENTS_DIR, ORDERS_CSV

PDFS = ("01_product_information.pdf", "02_shipping_and_delivery.pdf", "03_returns_refunds_support.pdf")
COLUMNS = "order_id customer_id product category quantity unit_price order_date order_status payment_method".split()
CATALOG = {
    "Electronics": {"Laptop Pro 14": 1199, "Wireless Headphones": 149,
                    "Smartwatch S2": 229, "Portable Charger": 39},
    "Home & Kitchen": {"Air Fryer XL": 119, "Coffee Maker": 89, "Cookware Set": 159, "Desk Lamp": 34},
    "Fashion": {"Running Shoes": 95, "Denim Jacket": 79, "Leather Wallet": 45, "Backpack": 65},
    "Beauty": {"Skincare Set": 72, "Hair Dryer": 58, "Electric Toothbrush": 69, "Perfume 50ml": 84},
    "Sports": {"Yoga Mat": 29, "Dumbbell Set": 135, "Fitness Tracker": 99, "Water Bottle": 19},
}
STATUSES = {"Processing", "Shipped", "Completed", "Cancelled", "Returned"}
PAYMENTS = {"Credit Card", "Debit Card", "PayPal", "Cash on Delivery"}


def check(label: str, passed: bool, detail: str) -> bool:
    print(f"PASS {label}" if passed else f"FAIL {label}: {detail}")
    return passed


def page_depth(page: PageObject) -> float:
    """Find the deepest body baseline as a fraction of page height, excluding footers."""
    height = float(page.mediabox.height)
    depth = 0.0

    def visit(text: str, cm: list, tm: list, font: object, size: float) -> None:
        nonlocal depth
        # Transform paragraph and table coordinates into page coordinates.
        y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
        if text.strip() and 40 < y < height and not re.fullmatch(r"Page \d+", text.strip()):
            depth = max(depth, 1 - y / height)

    page.extract_text(visitor_text=visit)
    return depth


def check_pdf(path: Path) -> bool:
    try:
        pages = PdfReader(path).pages
        depths = [page_depth(page) for page in pages]
    except Exception as error:
        return check(path.name, False, str(error))
    empty = [i for i, depth in enumerate(depths, 1) if not depth]
    text_ok = check(f"{path.name} body text on every page", bool(depths) and not empty,
                    f"{len(depths)} pages, empty pages {empty}")
    full = len(depths) >= 2 and min(depths[:2]) >= 0.80
    full_ok = check(f"{path.name} first two pages reach 80% depth", full,
                    f"{len(depths)} pages, depths {[f'{d:.1%}' for d in depths[:2]]}")
    return text_ok and full_ok


def valid_date(value: str) -> bool:
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        return False
    return parsed.year == 2025 and parsed.isoformat() == value


def row_rules(row: list[str]) -> dict[str, bool]:
    order, customer, product, category, qty, price, day, status, payment = row
    quantity_ok = qty in {"1", "2", "3", "4", "5"}
    price_ok = bool(re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", price))
    expected = CATALOG.get(category, {}).get(product)
    return {
        "no empty cells": all(cell.strip() for cell in row),
        "order ID format": bool(re.fullmatch(r"ORD-[0-9]{5}", order)),
        "customer ID range": bool(re.fullmatch(r"CUST-[0-9]{3}", customer)) and 1 <= int(customer[5:]) <= 250,
        "product and category": expected is not None,
        "integer quantity 1–5": quantity_ok,
        "decimal unit price matches catalog": price_ok and Decimal(price) == expected,
        "2025 ISO date": valid_date(day),
        "allowed status": status in STATUSES,
        "allowed payment": payment in PAYMENTS,
        "Cash on Delivery cap": payment != "Cash on Delivery" or (
            quantity_ok and price_ok and int(qty) * Decimal(price) <= 500
        ),
        "Processing and Shipped only in December": status not in {"Processing", "Shipped"}
        or day.startswith("2025-12-"),
    }


def uneven(label: str, values: Iterable[str]) -> bool:
    """Require two or more groups and a busiest group at least 20% above the quietest."""
    counts = Counter(values)
    low, high = min(counts.values()), max(counts.values())
    return check(f"uneven {label}", len(counts) >= 2 and high >= 1.2 * low,
                 f"{len(counts)} groups, min {low}, max {high}, need at least 20% spread")


def check_rows(rows: list[list[str]]) -> bool:
    results = []
    failures: dict[str, list[int]] = {}
    for number, row in enumerate(rows, 2):
        for label, passed in row_rules(row).items():
            bad = failures.setdefault(label, [])
            if not passed:
                bad.append(number)
    for label, bad in failures.items():
        results.append(check(label, not bad, f"{len(bad)} invalid, first rows {bad[:5]}"))

    n = len(rows)
    orders = {row[0] for row in rows}
    customers = {row[1] for row in rows}
    expected = {f"ORD-{i:05d}" for i in range(1, n + 1)}
    small = sum(row[4] in {"1", "2"} for row in rows)
    completed = sum(row[7] == "Completed" for row in rows)
    results.extend([
        check("unique orders", len(orders) == n, f"{n - len(orders)} repeated IDs"),
        check("consecutive IDs from ORD-00001", orders == expected, f"missing {sorted(expected - orders)[:5]}"),
        check("repeat customers", len(customers) < n, f"{n} distinct customers"),
        check("unique rows", len(set(map(tuple, rows))) == n, "duplicate records found"),
        check("majority quantities 1 or 2", small > n / 2, f"{small}/{n}"),
        check("majority Completed", completed > n / 2, f"{completed}/{n}"),
        uneven("products", (row[2] for row in rows)),
        uneven("customers", (row[1] for row in rows)),
        uneven("months", (row[6][:7] for row in rows)),
    ])
    return all(results)


def check_csv() -> bool:
    try:
        with ORDERS_CSV.open(encoding="utf-8", newline="") as source:
            reader = csv.reader(source, strict=True)
            header = next(reader, [])
            rows = list(reader)
    except (OSError, UnicodeError, csv.Error) as error:
        return check("read UTF-8 orders.csv", False, str(error))
    n = len(rows)
    bad = [i for i, row in enumerate(rows, 2) if len(row) != len(COLUMNS)]
    minimum = check("at least 1000 orders", n >= 1000, f"found {n}")
    planned = check("1500 orders", n == 1500, f"found {n}")
    columns = check("nine ordered columns", header == COLUMNS, f"found {header}")
    width = check("nine cells per row", not bad, f"first invalid rows {bad[:5]}")
    if not (columns and width and n):
        return False
    return check_rows(rows) and minimum and planned


def main() -> int:
    files = [path for path in DATA_DIR.rglob("*") if path.is_file()]
    results = []
    for suffix, expected in [(".pdf", {DOCUMENTS_DIR / name for name in PDFS}), (".csv", {ORDERS_CSV})]:
        actual = {path for path in files if path.suffix.lower() == suffix}
        results.append(check(f"exact planned {suffix} files", actual == expected,
                             f"missing {expected - actual}, extra {actual - expected}"))
    results.extend(check_pdf(DOCUMENTS_DIR / name) for name in PDFS)
    results.append(check_csv())
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
