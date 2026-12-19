"""Generate the synthetic NovaCart orders dataset."""

from __future__ import annotations

import calendar
import csv
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path
import random

RANDOM_SEED = 20250101
ROW_COUNT = 1500
YEAR = 2025
CUSTOMER_COUNT = 250
COD_MAX_ORDER_TOTAL = Decimal("500.00")

FIELDNAMES = (
    "order_id",
    "customer_id",
    "product",
    "category",
    "quantity",
    "unit_price",
    "order_date",
    "order_status",
    "payment_method",
)


@dataclass(frozen=True)
class ProductSpec:
    """Fixed catalog entry with a sampling weight for synthetic demand."""

    name: str
    category: str
    unit_price: Decimal
    weight: float


PRODUCTS: tuple[ProductSpec, ...] = (
    ProductSpec("Laptop Pro 14", "Electronics", Decimal("1199.00"), 2.1),
    ProductSpec("Wireless Headphones", "Electronics", Decimal("149.00"), 10.5),
    ProductSpec("Smartwatch S2", "Electronics", Decimal("229.00"), 4.2),
    ProductSpec("Portable Charger", "Electronics", Decimal("39.00"), 9.2),
    ProductSpec("Air Fryer XL", "Home & Kitchen", Decimal("119.00"), 6.4),
    ProductSpec("Coffee Maker", "Home & Kitchen", Decimal("89.00"), 6.8),
    ProductSpec("Cookware Set", "Home & Kitchen", Decimal("159.00"), 2.3),
    ProductSpec("Desk Lamp", "Home & Kitchen", Decimal("34.00"), 3.0),
    ProductSpec("Running Shoes", "Fashion", Decimal("95.00"), 8.4),
    ProductSpec("Denim Jacket", "Fashion", Decimal("79.00"), 4.5),
    ProductSpec("Leather Wallet", "Fashion", Decimal("45.00"), 3.3),
    ProductSpec("Backpack", "Fashion", Decimal("65.00"), 5.2),
    ProductSpec("Skincare Set", "Beauty", Decimal("72.00"), 7.6),
    ProductSpec("Hair Dryer", "Beauty", Decimal("58.00"), 3.5),
    ProductSpec("Electric Toothbrush", "Beauty", Decimal("69.00"), 4.0),
    ProductSpec("Perfume 50ml", "Beauty", Decimal("84.00"), 3.8),
    ProductSpec("Yoga Mat", "Sports", Decimal("29.00"), 5.8),
    ProductSpec("Dumbbell Set", "Sports", Decimal("135.00"), 2.6),
    ProductSpec("Fitness Tracker", "Sports", Decimal("99.00"), 4.8),
    ProductSpec("Water Bottle", "Sports", Decimal("19.00"), 10.0),
)

MONTH_WEIGHTS: tuple[float, ...] = (
    0.72,  # Jan
    0.68,  # Feb
    0.85,  # Mar
    0.92,  # Apr
    1.00,  # May
    0.96,  # Jun
    1.08,  # Jul
    1.12,  # Aug
    1.05,  # Sep
    1.18,  # Oct
    1.48,  # Nov
    1.66,  # Dec
)

QUANTITIES: tuple[int, ...] = (1, 2, 3, 4, 5)
QUANTITY_WEIGHTS: tuple[float, ...] = (0.48, 0.28, 0.12, 0.07, 0.05)

PAYMENT_METHODS_ALL: tuple[str, ...] = (
    "Credit Card",
    "Debit Card",
    "PayPal",
    "Cash on Delivery",
)
PAYMENT_WEIGHTS_ALL: tuple[float, ...] = (0.42, 0.24, 0.22, 0.12)

PAYMENT_METHODS_NO_COD: tuple[str, ...] = (
    "Credit Card",
    "Debit Card",
    "PayPal",
)
PAYMENT_WEIGHTS_NO_COD: tuple[float, ...] = (0.52, 0.26, 0.22)


def default_output_path() -> Path:
    """Resolve the orders CSV path relative to this script."""
    repo_root = Path(__file__).resolve().parent.parent
    return repo_root / "data" / "structured" / "orders.csv"


def build_customer_pool(rng: random.Random) -> tuple[list[str], list[float]]:
    """Create customer IDs with uneven repeat-purchase weights."""
    customer_ids = [f"CUST-{idx:03d}" for idx in range(1, CUSTOMER_COUNT + 1)]
    rng.shuffle(customer_ids)
    weights = [1.0 / ((rank + 4) ** 0.75) for rank in range(CUSTOMER_COUNT)]
    return customer_ids, weights


def pick_order_date(rng: random.Random) -> date:
    """Sample a 2025 order date with seasonal monthly variation."""
    month = rng.choices(range(1, 13), weights=MONTH_WEIGHTS, k=1)[0]
    days_in_month = calendar.monthrange(YEAR, month)[1]
    day = rng.randint(1, days_in_month)
    return date(YEAR, month, day)


def pick_order_status(order_date: date, rng: random.Random) -> str:
    """Choose a status consistent with the order date."""
    if order_date.month < 12:
        return rng.choices(
            ("Completed", "Cancelled", "Returned"),
            weights=(0.84, 0.08, 0.08),
            k=1,
        )[0]
    if order_date.day <= 20:
        return rng.choices(
            ("Completed", "Shipped", "Cancelled", "Returned"),
            weights=(0.72, 0.12, 0.08, 0.08),
            k=1,
        )[0]
    if order_date.day <= 27:
        return rng.choices(
            ("Completed", "Shipped", "Processing", "Cancelled", "Returned"),
            weights=(0.30, 0.42, 0.16, 0.07, 0.05),
            k=1,
        )[0]
    return rng.choices(
        ("Processing", "Shipped", "Cancelled", "Completed"),
        weights=(0.60, 0.25, 0.10, 0.05),
        k=1,
    )[0]


def pick_payment_method(order_total: Decimal, rng: random.Random) -> str:
    """Choose a payment method, enforcing the Cash on Delivery limit."""
    if order_total <= COD_MAX_ORDER_TOTAL:
        return rng.choices(PAYMENT_METHODS_ALL, weights=PAYMENT_WEIGHTS_ALL, k=1)[0]
    return rng.choices(PAYMENT_METHODS_NO_COD, weights=PAYMENT_WEIGHTS_NO_COD, k=1)[0]


def generate_orders(row_count: int = ROW_COUNT, seed: int = RANDOM_SEED) -> list[dict[str, str]]:
    """Generate deterministic NovaCart order rows sorted by order date."""
    rng = random.Random(seed)
    customer_ids, customer_weights = build_customer_pool(rng)
    product_weights = [product.weight for product in PRODUCTS]

    draft_rows: list[tuple[date, dict[str, str]]] = []
    seen_orders: set[tuple[str, ...]] = set()
    while len(draft_rows) < row_count:
        order_date = pick_order_date(rng)
        customer_id = rng.choices(customer_ids, weights=customer_weights, k=1)[0]
        product = rng.choices(PRODUCTS, weights=product_weights, k=1)[0]
        quantity = rng.choices(QUANTITIES, weights=QUANTITY_WEIGHTS, k=1)[0]
        order_total = product.unit_price * quantity
        order_status = pick_order_status(order_date, rng)
        payment_method = pick_payment_method(order_total, rng)

        row = {
            "customer_id": customer_id,
            "product": product.name,
            "category": product.category,
            "quantity": str(quantity),
            "unit_price": f"{product.unit_price:.2f}",
            "order_date": order_date.isoformat(),
            "order_status": order_status,
            "payment_method": payment_method,
        }
        signature = tuple(row.values())
        if signature in seen_orders:
            continue
        seen_orders.add(signature)
        draft_rows.append((order_date, row))

    # Python's sort is stable, so chronological ordering preserves deterministic tie order.
    draft_rows.sort(key=lambda item: item[0])

    orders: list[dict[str, str]] = []
    for index, (_, row) in enumerate(draft_rows, start=1):
        orders.append({"order_id": f"ORD-{index:05d}", **row})
    return orders


def write_orders_csv(orders: list[dict[str, str]], output_path: Path) -> None:
    """Write generated orders as UTF-8 CSV with a header row."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDNAMES, lineterminator="\n")
        writer.writeheader()
        writer.writerows(orders)


def main() -> None:
    """Generate and save the NovaCart orders dataset."""
    output_path = default_output_path()
    orders = generate_orders()
    write_orders_csv(orders, output_path)


if __name__ == "__main__":
    main()
