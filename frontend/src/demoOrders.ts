export type OrderLine = { productId: number; quantity: number; name: string; unit: string; price: number; vendorId: number; vendor: string };
export type QuantityAdjustment = { productId: number; previousQuantity: number; proposedQuantity: number; reason: string; status: "pending" | "accepted" | "declined"; proposedAt: string; respondedAt?: string };
export type VendorOrder = { vendorId: number; status: "pending" | "adjustment_pending" | "accepted" | "preparing" | "ready" | "completed" | "rejected"; adjustments?: QuantityAdjustment[]; rejectionReason?: string };
export type DemoOrderRecord = { orderNo: string; token: string; createdAt: string; total: number; items: OrderLine[]; vendorOrders: VendorOrder[] };

export const getLineQuantity = (sub: VendorOrder, line: OrderLine) => {
  const accepted = [...(sub.adjustments ?? [])].reverse().find(item => item.productId === line.productId && item.status === "accepted");
  return accepted?.proposedQuantity ?? line.quantity;
};

export const getVendorSubtotal = (order: DemoOrderRecord, sub: VendorOrder) => sub.status === "rejected" ? 0 : order.items.filter(line => line.vendorId === sub.vendorId).reduce((sum, line) => sum + line.price * getLineQuantity(sub, line), 0);

export const getOrderTotal = (order: DemoOrderRecord) => order.vendorOrders.reduce((sum, sub) => sum + getVendorSubtotal(order, sub), 0);

export function proposeQuantityAdjustment(order: DemoOrderRecord, vendorId: number, productId: number, proposedQuantity: number, reason: string, proposedAt: string): DemoOrderRecord {
  const sub = order.vendorOrders.find(row => row.vendorId === vendorId);
  const line = order.items.find(row => row.vendorId === vendorId && row.productId === productId);
  if (sub?.adjustments?.some(item => item.status === "pending")) throw new Error("此子訂單已有待會員確認的調整");
  if (!sub || !line || !["pending", "accepted"].includes(sub.status) || !Number.isInteger(proposedQuantity) || proposedQuantity < 1 || proposedQuantity >= getLineQuantity(sub, line) || !reason.trim()) {
    throw new Error("數量調整資料不正確或此子訂單目前不可調整");
  }
  const adjustment: QuantityAdjustment = { productId, previousQuantity: getLineQuantity(sub, line), proposedQuantity, reason: reason.trim(), status: "pending", proposedAt };
  return { ...order, vendorOrders: order.vendorOrders.map(row => row.vendorId === vendorId ? { ...row, status: "adjustment_pending", adjustments: [...(row.adjustments ?? []), adjustment] } : row) };
}

export function respondToQuantityAdjustment(order: DemoOrderRecord, vendorId: number, adjustmentIndex: number, accept: boolean, respondedAt: string): DemoOrderRecord {
  const sub = order.vendorOrders.find(row => row.vendorId === vendorId);
  const adjustment = sub?.adjustments?.[adjustmentIndex];
  if (!sub || sub.status !== "adjustment_pending" || !adjustment || adjustment.status !== "pending") throw new Error("找不到待回覆的數量調整");
  return { ...order, vendorOrders: order.vendorOrders.map(row => row.vendorId !== vendorId ? row : {
    ...row,
    adjustments: row.adjustments?.map((item, index) => index === adjustmentIndex ? { ...item, status: accept ? "accepted" : "declined", respondedAt } : item),
    status: accept ? "accepted" : "rejected",
    rejectionReason: accept ? undefined : "會員不同意攤販提出的數量調整",
  }) };
}

export function rejectVendorSuborder(order: DemoOrderRecord, vendorId: number, reason: string): DemoOrderRecord {
  const sub = order.vendorOrders.find(row => row.vendorId === vendorId);
  if (!sub || !["pending", "accepted"].includes(sub.status) || !reason.trim()) throw new Error("拒接原因不可空白，且只能退回尚未備貨的子訂單");
  return { ...order, vendorOrders: order.vendorOrders.map(row => row.vendorId === vendorId ? { ...row, status: "rejected", rejectionReason: reason.trim() } : row) };
}

