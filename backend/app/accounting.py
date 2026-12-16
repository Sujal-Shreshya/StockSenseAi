"""Pure money maths for linear USD contracts. No database, no network."""


def pnl(entry: float, price: float, size: int, contract_value: float) -> float:
    """size is signed: positive for long, negative for short."""
    return (price - entry) * size * contract_value


def apply_fill(size: int, entry: float, delta: int, price: float, contract_value: float):
    """Apply a signed fill to a position. Returns (new_size, new_entry, realised)."""
    if size == 0 or (size > 0) == (delta > 0):
        total = size + delta
        return total, (abs(size) * entry + abs(delta) * price) / abs(total), 0.0
    closed = min(abs(size), abs(delta))
    realised = pnl(entry, price, closed if size > 0 else -closed, contract_value)
    total = size + delta
    if total == 0:
        return 0, 0.0, realised
    flipped = (total > 0) != (size > 0)
    return total, price if flipped else entry, realised


def fee(product: dict, price: float, size: int, spot: float) -> float:
    cv, rate = product["contract_value"], product["taker_fee"]
    if product["type"].endswith("options"):
        return min(rate * spot * size * cv, 0.10 * price * size * cv)
    return rate * price * size * cv


def margin(product: dict, size: int, price: float, spot: float, leverage: int) -> float:
    qty = abs(size) * product["contract_value"]
    if not product["type"].endswith("options"):
        return qty * price / leverage
    if size > 0:  # long option: the premium paid
        return qty * price
    return qty * (price + 0.10 * spot)  # short option
