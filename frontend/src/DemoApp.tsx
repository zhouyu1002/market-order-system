import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, CircleCheck, ClipboardList, Leaf, Minus, Plus, RotateCcw, ShieldCheck, ShoppingBasket, Store, TicketCheck, Truck } from "lucide-react";
import "./demo.css";

type Role = "member" | "vendor_a" | "vendor_b" | "vendor_c" | "admin";
type Product = { id: number; vendorId: number; vendor: string; name: string; category: string; price: number; unit: string; description: string; available: boolean };
type CartLine = { productId: number; quantity: number };
type OrderLine = CartLine & { name: string; unit: string; price: number; vendorId: number; vendor: string };
type QuantityAdjustment = { productId: number; previousQuantity: number; proposedQuantity: number; reason: string; status: "pending" | "accepted" | "declined"; proposedAt: string; respondedAt?: string };
type VendorOrder = { vendorId: number; status: "pending" | "adjustment_pending" | "accepted" | "preparing" | "ready" | "completed" | "rejected"; adjustments?: QuantityAdjustment[]; rejectionReason?: string };
type DemoOrder = { orderNo: string; token: string; createdAt: string; total: number; items: OrderLine[]; vendorOrders: VendorOrder[] };
type DemoState = { products: Product[]; cart: CartLine[]; orders: DemoOrder[]; application: "pending" | "approved" | "rejected"; categories: string[] };

const STORAGE_KEY = "market_order_demo_v1";
const freshState = (): DemoState => ({
  categories: ["葉菜類", "水果類", "根莖類"],
  application: "pending",
  cart: [],
  orders: [],
  products: [
    { id: 1, vendorId: 1, vendor: "阿美青菜攤", name: "有機小白菜", category: "葉菜類", price: 35, unit: "把", description: "清晨採收，口感清甜。", available: true },
    { id: 2, vendorId: 1, vendor: "阿美青菜攤", name: "台灣高麗菜", category: "葉菜類", price: 48, unit: "顆", description: "當季鮮甜高麗菜。", available: true },
    { id: 3, vendorId: 2, vendor: "大樹水果行", name: "茂谷柑", category: "水果類", price: 80, unit: "斤", description: "皮薄多汁，產地直送。", available: true },
    { id: 4, vendorId: 2, vendor: "大樹水果行", name: "珍珠芭樂", category: "水果類", price: 55, unit: "袋", description: "爽脆清香，現採裝袋。", available: true },
    { id: 5, vendorId: 3, vendor: "田園根莖舖", name: "紅蘿蔔", category: "根莖類", price: 30, unit: "袋", description: "煮湯、炒菜都合適。", available: true },
    { id: 6, vendorId: 3, vendor: "田園根莖舖", name: "馬鈴薯", category: "根莖類", price: 42, unit: "袋", description: "鬆軟綿密，料理百搭。", available: true },
  ],
});

function readState(): DemoState {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return { ...freshState(), ...JSON.parse(saved) } as DemoState;
  } catch { /* A malformed local demo snapshot falls back to the sample data. */ }
  return freshState();
}

const roleNames: Record<Role, string> = { member: "消費者會員", vendor_a: "攤販｜阿美青菜攤", vendor_b: "攤販｜大樹水果行", vendor_c: "攤販｜田園根莖舖", admin: "市場管理員" };
const statusNames: Record<VendorOrder["status"], string> = { pending: "待攤販確認", adjustment_pending: "待會員確認數量", accepted: "已接單", preparing: "備貨中", ready: "可取貨", completed: "已完成取貨", rejected: "本攤未成立" };
const money = (amount: number) => `NT$ ${amount.toLocaleString("zh-TW")}`;
const getLineQuantity = (sub: VendorOrder, line: OrderLine) => {
  const accepted = [...(sub.adjustments ?? [])].reverse().find(item => item.productId === line.productId && item.status === "accepted");
  return accepted?.proposedQuantity ?? line.quantity;
};
const getVendorSubtotal = (order: DemoOrder, sub: VendorOrder) => sub.status === "rejected" ? 0 : order.items.filter(line => line.vendorId === sub.vendorId).reduce((sum, line) => sum + line.price * getLineQuantity(sub, line), 0);
const getOrderTotal = (order: DemoOrder) => order.vendorOrders.reduce((sum, sub) => sum + getVendorSubtotal(order, sub), 0);

export default function DemoApp() {
  const [data, setData] = useState<DemoState>(readState);
  const [role, setRole] = useState<Role>("member");
  const [page, setPage] = useState("browse");
  const [category, setCategory] = useState("全部商品");
  const [notice, setNotice] = useState("");
  const [scanToken, setScanToken] = useState("");
  const [verifiedOrder, setVerifiedOrder] = useState<DemoOrder | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [proposalInputs, setProposalInputs] = useState<Record<string, { quantity: string; reason: string }>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }, [data]);
  useEffect(() => { setVerifiedOrder(null); setScanToken(""); }, [role]);
  const vendorId = role === "vendor_a" ? 1 : role === "vendor_b" ? 2 : role === "vendor_c" ? 3 : 0;
  const cartCount = data.cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = data.cart.reduce((sum, item) => sum + (data.products.find(p => p.id === item.productId)?.price ?? 0) * item.quantity, 0);
  const products = useMemo(() => data.products.filter(p => p.available && (category === "全部商品" || p.category === category)), [data.products, category]);
  const update = (mutator: (current: DemoState) => DemoState) => setData(current => mutator(current));
  const addToCart = (productId: number) => {
    update(current => ({ ...current, cart: current.cart.some(line => line.productId === productId) ? current.cart.map(line => line.productId === productId ? { ...line, quantity: line.quantity + 1 } : line) : [...current.cart, { productId, quantity: 1 }] }));
    setNotice("已加入購物車");
  };
  const setQuantity = (productId: number, quantity: number) => update(current => ({ ...current, cart: quantity <= 0 ? current.cart.filter(line => line.productId !== productId) : current.cart.map(line => line.productId === productId ? { ...line, quantity } : line) }));
  const checkout = () => {
    if (!data.cart.length) return;
    const items = data.cart.map(line => {
      const product = data.products.find(p => p.id === line.productId)!;
      return { ...line, name: product.name, unit: product.unit, price: product.price, vendorId: product.vendorId, vendor: product.vendor };
    });
    const order: DemoOrder = { orderNo: `MO-${Date.now().toString().slice(-8)}`, token: `PICK-${crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`, createdAt: new Date().toLocaleString("zh-TW"), total: items.reduce((sum, line) => sum + line.price * line.quantity, 0), items, vendorOrders: [...new Set(items.map(line => line.vendorId))].map(id => ({ vendorId: id, status: "pending" })) };
    update(current => ({ ...current, cart: [], orders: [order, ...current.orders] }));
    setPage("orders");
    setNotice("預購完成！系統已依攤販拆分子訂單。");
  };
  const myOrders = data.orders.filter(order => order.items.some(item => item.vendorId === vendorId));
  const proposeAdjustment = (orderNo: string, productId: number, proposedQuantity: number, reason: string) => {
    const order = data.orders.find(row => row.orderNo === orderNo);
    const sub = order?.vendorOrders.find(row => row.vendorId === vendorId);
    const line = order?.items.find(row => row.vendorId === vendorId && row.productId === productId);
    if (!order || !sub || !line || !Number.isFinite(proposedQuantity) || proposedQuantity < 1 || proposedQuantity >= getLineQuantity(sub, line) || !reason.trim()) return;
    const adjustment: QuantityAdjustment = { productId, previousQuantity: getLineQuantity(sub, line), proposedQuantity, reason: reason.trim(), status: "pending", proposedAt: new Date().toLocaleString("zh-TW") };
    update(current => ({ ...current, orders: current.orders.map(row => row.orderNo !== orderNo ? row : { ...row, vendorOrders: row.vendorOrders.map(item => item.vendorId !== vendorId ? item : { ...item, status: "adjustment_pending", adjustments: [...(item.adjustments ?? []), adjustment] }) }) }));
    setProposalInputs(current => ({ ...current, [`${orderNo}:${productId}`]: { quantity: "", reason: "" } }));
    setNotice("數量調整已送給會員，等候會員回覆後才會更新本攤金額。");
  };
  const respondToAdjustment = (orderNo: string, vendorId: number, adjustmentIndex: number, accept: boolean) => {
    update(current => {
      const orders = current.orders.map(order => {
        if (order.orderNo !== orderNo) return order;
        const vendorOrders = order.vendorOrders.map(sub => {
          if (sub.vendorId !== vendorId) return sub;
          const adjustments = [...(sub.adjustments ?? [])].map((item, index) => index === adjustmentIndex ? { ...item, status: accept ? "accepted" as const : "declined" as const, respondedAt: new Date().toLocaleString("zh-TW") } : item);
          return { ...sub, adjustments, status: (accept ? "accepted" : "rejected") as VendorOrder["status"], rejectionReason: accept ? undefined : "會員不同意攤販提出的數量調整" };
        });
        return { ...order, vendorOrders };
      });
      return { ...current, orders };
    });
    setNotice(accept ? "已同意此攤數量調整，其他攤販訂單不受影響。" : "已拒絕此攤數量調整，只有這張攤販子訂單取消。其他攤販訂單不受影響。");
  };
  const rejectVendorOrder = (orderNo: string, reason: string) => {
    if (!reason.trim()) { setNotice("請填寫拒接原因，讓會員知道本攤為何無法供貨。"); return; }
    update(current => ({ ...current, orders: current.orders.map(order => order.orderNo !== orderNo ? order : { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === vendorId ? { ...sub, status: "rejected", rejectionReason: reason.trim() } : sub) }) }));
    setRejectReasons(current => ({ ...current, [orderNo]: "" }));
    setNotice("已退回本攤子訂單；主訂單及其他攤販子訂單保留。");
  };
  const updateVendorOrder = (orderNo: string, next: VendorOrder["status"]) => {
    update(current => ({ ...current, orders: current.orders.map(order => order.orderNo === orderNo ? { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === vendorId ? { ...sub, status: next } : sub) } : order) }));
    setVerifiedOrder(current => current?.orderNo === orderNo ? { ...current, vendorOrders: current.vendorOrders.map(sub => sub.vendorId === vendorId ? { ...sub, status: next } : sub) } : current);
  };
  const verifyPickup = () => {
    const match = data.orders.find(order => order.token.trim().toUpperCase() === scanToken.trim().toUpperCase() && order.vendorOrders.some(sub => sub.vendorId === vendorId && sub.status !== "rejected") && order.items.some(item => item.vendorId === vendorId));
    setVerifiedOrder(match ?? null);
    if (!match) setNotice("取貨碼無效、此單不屬於目前攤位，或本攤子訂單已退回。");
  };
  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setData(freshState()); setRole("member"); setPage("browse"); setVerifiedOrder(null); setNotice("演示資料已重設");
  };
  const approve = () => { update(current => ({ ...current, application: "approved" })); setNotice("演示：攤販申請已核准。切換到攤販角色即可操作。"); };
  const addCategory = (event: React.FormEvent) => { event.preventDefault(); const value = newCategory.trim(); if (!value || data.categories.includes(value)) return; update(current => ({ ...current, categories: [...current.categories, value] })); setNewCategory(""); setNotice("演示分類已新增"); };

  return <div className="demo-shell">
    <header className="demo-topbar"><a className="demo-brand" href="#top"><span className="demo-mark"><Leaf size={21} /></span><span><strong>市場蔬果智慧預購</strong><small>MARKET ORDER SYSTEM · INTERACTIVE DEMO</small></span></a><div className="demo-actions"><span className="demo-local"><ShieldCheck size={15} />僅此瀏覽器保存演示資料</span><button className="demo-reset" onClick={reset}><RotateCcw size={15} />重設</button></div></header>
    <div className="demo-banner"><strong>互動演示模式</strong><span>所有操作均為模擬，不連接正式後端、不會真的付款或建立正式訂單。</span></div>
    <main className="demo-main" id="top">
      <section className="demo-heading"><div><span className="demo-eyebrow">FRESH MARKET · SMART ORDER</span><h1>從選購到取貨，<em>走一遍市場預購。</em></h1><p>切換不同角色，體驗跨攤購物、分單、備貨和現場取貨流程。</p></div><div className="demo-heading-art" aria-hidden="true">🥬　🍊　🥕</div></section>
      <section className="demo-rolebar"><div className="demo-role-label"><span>目前體驗角色</span><strong>{roleNames[role]}</strong></div><label className="demo-role-select">切換角色 <ChevronDown size={16} /><select value={role} onChange={e => { setRole(e.target.value as Role); setPage(e.target.value === "member" ? "browse" : e.target.value === "admin" ? "admin" : "vendor"); }}>{Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></section>
      {notice && <div className="demo-notice"><Check size={17} />{notice}<button onClick={() => setNotice("")}>關閉</button></div>}
      {role === "member" ? <>
        <nav className="demo-tabs"><button className={page === "browse" ? "active" : ""} onClick={() => setPage("browse")}><ShoppingBasket size={16} />逛市場</button><button className={page === "cart" ? "active" : ""} onClick={() => setPage("cart")}><ShoppingBasket size={16} />購物車 <b>{cartCount}</b></button><button className={page === "orders" ? "active" : ""} onClick={() => setPage("orders")}><ClipboardList size={16} />我的預購 <b>{data.orders.length}</b></button></nav>
        {page === "browse" && <><div className="demo-categories">{["全部商品", ...data.categories].map(name => <button className={category === name ? "selected" : ""} key={name} onClick={() => setCategory(name)}>{name}</button>)}</div><div className="demo-product-grid">{products.map(product => <article className="demo-product" key={product.id}><div className={`demo-product-emoji emoji-${product.id}`}>{["🥬", "🥗", "🍊", "🍐", "🥕", "🥔"][product.id - 1] ?? "🍎"}<span>{product.category}</span></div><div className="demo-product-body"><small className="demo-vendor-name"><Store size={13} />{product.vendor}</small><h3>{product.name}</h3><p>{product.description}</p><div className="demo-product-foot"><strong>{money(product.price)}<small>／{product.unit}</small></strong><button onClick={() => addToCart(product.id)}><Plus size={16} />加入</button></div></div></article>)}</div></>}
        {page === "cart" && <section className="demo-card"><div className="demo-section-title"><div><span>SHOPPING CART</span><h2>購物車</h2></div><strong>{money(cartTotal)}</strong></div>{!data.cart.length ? <div className="demo-empty">購物車還沒有商品，先去逛市場吧。</div> : <><div className="demo-cart-list">{data.cart.map(line => { const product = data.products.find(p => p.id === line.productId)!; return <article className="demo-cart-line" key={product.id}><div><small>{product.vendor}</small><strong>{product.name}</strong><span>{money(product.price)}／{product.unit}</span></div><div className="demo-qty"><button onClick={() => setQuantity(product.id, line.quantity - 1)} aria-label="減少"><Minus size={15} /></button><b>{line.quantity}</b><button onClick={() => setQuantity(product.id, line.quantity + 1)} aria-label="增加"><Plus size={15} /></button></div><strong>{money(product.price * line.quantity)}</strong></article>; })}</div><div className="demo-vendor-split"><Truck size={18} /><span>結帳後將自動拆成 <b>{new Set(data.cart.map(line => data.products.find(p => p.id === line.productId)?.vendorId)).size}</b> 個攤販子訂單，各攤現場付款取貨。</span></div><button className="demo-primary" onClick={checkout}>送出預購並拆單 <span>·</span> {money(cartTotal)}</button></>}</section>}
        {page === "orders" && <section className="demo-card">
          <div className="demo-section-title"><div><span>YOUR PREORDERS</span><h2>我的預購</h2></div></div>
          {!data.orders.length ? <div className="demo-empty">完成結帳後，總取貨碼與攤販進度會顯示在這裡。</div> : data.orders.map(order => <article className="demo-order-card" key={order.orderNo}>
            <div className="demo-order-head"><div><small>主訂單 · {order.createdAt}</small><strong>{order.orderNo}</strong></div><strong>{money(getOrderTotal(order))}</strong></div>
            <p className="demo-hint">各攤子訂單獨立成立；拒接或取消一攤不會取消其他攤。金額依已同意的供貨數量計算。</p>
            <div className="demo-pickup"><div className="demo-code-pattern" aria-hidden="true">▦ ▥ ▦<br />▥ ▦ ▥<br />▦ ▥ ▦</div><div><small>總取貨碼（演示用）</small><strong>{order.token}</strong><p>此碼不含會員個資。各攤販只能查詢自家子訂單。</p></div></div>
            <div className="demo-suborders">{order.vendorOrders.map(sub => {
              const vendor = order.items.find(item => item.vendorId === sub.vendorId)?.vendor ?? "攤販";
              const lines = order.items.filter(item => item.vendorId === sub.vendorId);
              const pendingIndex = (sub.adjustments ?? []).findIndex(item => item.status === "pending");
              return <div className="demo-suborder demo-suborder-detail" key={sub.vendorId}>
                <div className="demo-suborder-title"><Store size={17} /><strong>{vendor}</strong><span>{lines.map(line => `${line.name} × ${getLineQuantity(sub, line)}`).join("、")}</span><span className={`demo-status status-${sub.status}`}>{statusNames[sub.status]}</span></div>
                <div className="demo-suborder-amount">本攤金額：<strong>{money(getVendorSubtotal(order, sub))}</strong>{sub.rejectionReason && <span>未成立原因：{sub.rejectionReason}</span>}</div>
                {(sub.adjustments ?? []).map((adjustment, index) => <div className={`demo-adjustment ${adjustment.status}`} key={`${adjustment.productId}-${index}`}>
                  <div><strong>{lines.find(line => line.productId === adjustment.productId)?.name ?? "商品"}</strong><span>原訂 {adjustment.previousQuantity}，攤販可供 {adjustment.proposedQuantity}</span><small>原因：{adjustment.reason}</small></div>
                  {adjustment.status === "pending" ? <div className="demo-adjustment-actions"><button className="demo-primary" onClick={() => respondToAdjustment(order.orderNo, sub.vendorId, index, true)}>同意並更新金額</button><button className="demo-secondary" onClick={() => respondToAdjustment(order.orderNo, sub.vendorId, index, false)}>不同意，取消本攤</button></div> : <span className={`demo-status status-${adjustment.status === "accepted" ? "accepted" : "rejected"}`}>{adjustment.status === "accepted" ? "會員已同意" : "會員不同意，本攤取消"}</span>}
                </div>)}
                {pendingIndex < 0 && sub.status === "pending" && <p className="demo-hint">等候攤販確認供貨。</p>}
              </div>;
            })}</div>
          </article>)}</section>}
      </> : role === "admin" ? <section className="demo-admin-grid"><article className="demo-card"><div className="demo-section-title"><div><span>VENDOR REVIEW</span><h2>攤販申請審核</h2></div><ClipboardList size={21} /></div><div className="demo-application"><div><small>演示申請 #D-001 · A-01 攤位</small><strong>阿美青菜攤</strong><span>聯絡人：林小姐 · 販售當季蔬菜</span></div><span className={`demo-status ${data.application === "approved" ? "status-completed" : "status-pending"}`}>{data.application === "approved" ? "已核准" : "待審核"}</span></div>{data.application === "pending" ? <button className="demo-primary" onClick={approve}><Check size={17} />核准攤販申請</button> : <p className="demo-hint">已核准。切換至阿美青菜攤角色可體驗攤販功能。</p>}</article><article className="demo-card"><div className="demo-section-title"><div><span>CATEGORY MANAGEMENT</span><h2>商品分類</h2></div></div><form className="demo-add-category" onSubmit={addCategory}><input value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="輸入新分類名稱" /><button type="submit"><Plus size={16} />新增</button></form><div className="demo-category-list">{data.categories.map(name => <span key={name}>{name}<b>啟用</b></span>)}</div><p className="demo-hint">分類異動僅存於目前瀏覽器的演示資料。</p></article><article className="demo-card demo-wide"><div className="demo-section-title"><div><span>SYSTEM OVERVIEW</span><h2>演示訂單摘要</h2></div></div><div className="demo-stats"><div><span>主訂單</span><strong>{data.orders.length}</strong></div><div><span>攤販子訂單</span><strong>{data.orders.reduce((sum, order) => sum + order.vendorOrders.length, 0)}</strong></div><div><span>商品品項</span><strong>{data.products.length}</strong></div></div></article></section> : <section className="demo-vendor-layout"><div className="demo-vendor-nav"><button className={page === "vendor" ? "active" : ""} onClick={() => setPage("vendor")}><Store size={17} />我的攤位</button><button className={page === "scan" ? "active" : ""} onClick={() => setPage("scan")}><TicketCheck size={17} />取貨驗證</button></div>{page === "scan" ? <section className="demo-card"><div className="demo-section-title"><div><span>PICKUP VERIFICATION</span><h2>掃描總取貨碼</h2></div><TicketCheck size={21} /></div><p className="demo-hint">演示時請從會員「我的預購」複製取貨碼，再切換回攤販角色輸入。系統會依目前攤位只顯示自家子訂單；已退回的子訂單不能掃碼完成。</p><div className="demo-scan-form"><input value={scanToken} onChange={e => setScanToken(e.target.value)} placeholder="輸入演示取貨碼，例如 PICK-..." /><button className="demo-primary" onClick={verifyPickup}>驗證取貨碼</button></div>{verifiedOrder && (() => { const sub = verifiedOrder.vendorOrders.find(row => row.vendorId === vendorId)!; const lines = verifiedOrder.items.filter(item => item.vendorId === vendorId); return <div className="demo-verified"><div className="demo-verified-head"><CircleCheck size={20} /><strong>驗證成功：僅顯示本攤子訂單</strong><span>{verifiedOrder.orderNo}</span></div><div className="demo-verified-lines">{lines.map(line => <span key={line.productId}>{line.name} × {getLineQuantity(sub, line)} {line.unit}</span>)}</div><div className="demo-verified-total"><span>本攤金額（現場付款）</span><strong>{money(getVendorSubtotal(verifiedOrder, sub))}</strong></div><div className="demo-flow"><span className={sub.status !== "pending" ? "done" : "current"}>接單</span><i /><span className={["preparing", "ready", "completed"].includes(sub.status) ? "done" : sub.status === "accepted" ? "current" : ""}>備貨</span><i /><span className={["ready", "completed"].includes(sub.status) ? "done" : sub.status === "preparing" ? "current" : ""}>可取貨</span><i /><span className={sub.status === "completed" ? "done" : ""}>完成</span></div>{sub.status === "pending" && <button className="demo-primary" onClick={() => updateVendorOrder(verifiedOrder.orderNo, "accepted")}>確認接單</button>}{sub.status === "accepted" && <button className="demo-primary" onClick={() => updateVendorOrder(verifiedOrder.orderNo, "preparing")}>開始備貨</button>}{sub.status === "preparing" && <button className="demo-primary" onClick={() => updateVendorOrder(verifiedOrder.orderNo, "ready")}>通知消費者可取貨</button>}{sub.status === "ready" && <button className="demo-primary" onClick={() => updateVendorOrder(verifiedOrder.orderNo, "completed")}><Check size={16} />確認現場付款與交貨完成</button>}{sub.status === "completed" && <p className="demo-hint">此攤子訂單已完成；此演示不能重複完成取貨。</p>}</div>; })()}</section> : <><section className="demo-card"><div className="demo-section-title"><div><span>VENDOR WORKSPACE</span><h2>{roleNames[role]}</h2></div><Store size={21} /></div><p className="demo-hint">這裡只會顯示目前登入攤位的商品和子訂單。</p><div className="demo-vendor-products">{data.products.filter(product => product.vendorId === vendorId).map(product => <div key={product.id}><span>{product.name}<small>{product.category}</small></span><strong>{money(product.price)}／{product.unit}</strong><span className="demo-status status-ready">人工確認供貨</span></div>)}</div></section><section className="demo-card"><div className="demo-section-title"><div><span>VENDOR ORDERS</span><h2>我的子訂單</h2></div><button className="demo-link" onClick={() => setPage("scan")}>掃碼驗證 →</button></div>{myOrders.length === 0 ? <div className="demo-empty">尚無消費者預購。先以會員角色完成一次跨攤結帳。</div> : myOrders.map(order => {
            const sub = order.vendorOrders.find(row => row.vendorId === vendorId)!;
            const lines = order.items.filter(item => item.vendorId === vendorId);
            return <article className="demo-vendor-order" key={order.orderNo}>
              <div className="demo-order-head"><div><small>{order.orderNo} · {order.createdAt}</small><strong>{lines.map(line => `${line.name} × ${getLineQuantity(sub, line)}`).join("、")}</strong></div><span className={`demo-status status-${sub.status}`}>{statusNames[sub.status]}</span></div>
              <strong>{money(getVendorSubtotal(order, sub))} · 現場收款</strong>
              {sub.rejectionReason && <p className="demo-hint">退回原因：{sub.rejectionReason}</p>}
              {sub.status !== "rejected" && <div className="demo-vendor-adjustments"><strong>商品供貨數量</strong>{lines.map(line => {
                const key = `${order.orderNo}:${line.productId}`;
                const input = proposalInputs[key] ?? { quantity: String(getLineQuantity(sub, line)), reason: "" };
                return <div className="demo-vendor-adjust-row" key={line.productId}><span>{line.name} · 原訂 {line.quantity}，目前確認 {getLineQuantity(sub, line)}</span>
                  {(sub.status === "pending" || sub.status === "accepted") && getLineQuantity(sub, line) > 1 && <><label>可供<input type="number" min="1" max={getLineQuantity(sub, line) - 1} value={input.quantity} onChange={event => setProposalInputs(current => ({ ...current, [key]: { ...input, quantity: event.target.value } }))} /></label><input aria-label={`${line.name}調整原因`} value={input.reason} onChange={event => setProposalInputs(current => ({ ...current, [key]: { ...input, reason: event.target.value } }))} placeholder="調整原因，例如現貨不足" /><button className="demo-secondary" onClick={() => proposeAdjustment(order.orderNo, line.productId, Number(input.quantity), input.reason)}>提出調整請會員同意</button></>}
                </div>;
              })}</div>}
              {(sub.status === "pending" || sub.status === "accepted") && <div className="demo-vendor-reject"><input aria-label={`${order.orderNo}拒接原因`} value={rejectReasons[order.orderNo] ?? ""} onChange={event => setRejectReasons(current => ({ ...current, [order.orderNo]: event.target.value }))} placeholder="無法供貨時填寫拒接原因" /><button className="demo-danger" onClick={() => rejectVendorOrder(order.orderNo, rejectReasons[order.orderNo] ?? "")}>拒接／退回本攤子訂單</button></div>}
              <button className="demo-link" onClick={() => { setScanToken(order.token); setPage("scan"); setVerifiedOrder(order); }}>開啟此單驗證 →</button>
            </article>;
          })}</section></>}</section>}
      <footer className="demo-footer">市場蔬果智慧預購暨分攤取貨系統 <span>GitHub Pages 互動演示 · 非正式交易系統</span></footer>
    </main>
  </div>;
}

