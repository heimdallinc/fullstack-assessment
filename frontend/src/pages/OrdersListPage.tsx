import type { Order } from "../types";
import { Link } from "react-router-dom";


export default function OrdersListPage({ orders }: { orders: Order[] }) {
  if (orders.length === 0) {
    return (
      <div className="page">
        <h1>Your Orders</h1>
        <p>You have no orders yet.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Your Orders</h1>
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Total</th>
            <th>Status</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id}>
              <td>
                <Link to={`/orders/${order.id}`}>{order.id}</Link>
              </td>
              <td>${order.totalAmount}</td>
              <td>{order.status}</td>
              <td>{new Date(order.createdAt).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
