import { orderNumber } from "../utils/orderNumber";

/**
 * An order's number as a small ticket: the label on the left, a perforation, the number on the right. It never
 * wraps, so it holds its shape on a narrow phone. `size` is "lg" on the confirmation page and "sm" in lists.
 */
export default function OrderNumber({ id, label, size = "sm" }) {
  return (
    <span className={`order-number order-number-${size}`}>
      <span className="order-number-label">{label}</span>
      <span className="order-number-value">
        <span className="order-number-hash" aria-hidden="true">
          #
        </span>
        {orderNumber(id)}
      </span>
    </span>
  );
}
