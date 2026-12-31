import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, ClipboardList, Eye, EyeOff, ImagePlus, Leaf, LogOut, Pencil, Plus, ShieldCheck, Store, Trash2, UserRound, X } from "lucide-react";
import DemoApp from "./DemoApp";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";
type User = { id: number; phone: string; roles: string[] };
type StallOption = { id: number; stall_code: string; stall_name: string | null; location_text: string };
type Application = {
  id: number;
  user_id: number;
  stall_id: number;
  vendor_name: string;
  contact_name: string;
  contact_phone: string;
  description?: string | null;
  status: string;
  review_note?: string | null;
  created_at: string;
};
type Category = { id: number; category_name: string; sort_order: number; is_active: boolean };
type ProductImage = { id: number; image_path: string; alt_text?: string | null; sort_order: number };
type Product = {
  id: number;
  category_id: number | null;
  product_name: string;
  description: string | null;
  price: string;
  unit: string;
  min_quantity: string;
  quantity_step: string;
  is_available: boolean;
  images: ProductImage[];
};

async function api<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof payload.detail === "string" ? payload.detail : "操作失敗，請稍後再試";
    throw new Error(detail);
  }
  return payload as T;
}

export default function App() {
  if (DEMO_MODE) return <DemoApp />;

  const [token, setToken] = useState(() => sessionStorage.getItem("market_access_token") ?? "");
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refreshUser = useCallback(async (accessToken: string) => {
    const me = await api<User>("/api/v1/auth/me", accessToken);
    setUser(me);
  }, []);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    refreshUser(token)
      .catch(() => {
        sessionStorage.removeItem("market_access_token");
        setToken("");
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [token, refreshUser]);

  const signOut = async () => {
    let serverRevoked = false;
    try {
      await api<void>("/api/v1/auth/logout", token, { method: "POST" });
      serverRevoked = true;
    } catch {
      // Always clear the local token, even if the server is unreachable.
    }
    sessionStorage.removeItem("market_access_token");
    setToken("");
    setUser(null);
    setNotice(serverRevoked ? "已安全登出" : "本機登入資料已清除；伺服器撤銷未確認");
    setError("");
  };

  const onAuthenticated = async (accessToken: string) => {
    sessionStorage.setItem("market_access_token", accessToken);
    setToken(accessToken);
    await refreshUser(accessToken);
    setNotice("登入成功");
    setError("");
  };

  const roles = useMemo(() => new Set(user?.roles ?? []), [user]);
  if (loading) return <div className="loading-screen"><Leaf size={30} />正在確認登入狀態…</div>;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/">
          <span className="brand-mark"><Leaf size={23} /></span>
          <span><strong>市場蔬果智慧預購</strong><small>MARKET ORDER SYSTEM</small></span>
        </a>
        {user ? (
          <div className="account-area">
            <span className="user-chip"><UserRound size={16} />{user.phone}</span>
            <button className="button button-ghost button-small" onClick={signOut}><LogOut size={16} />登出</button>
          </div>
        ) : <span className="secure-label"><ShieldCheck size={16} />安全會員服務</span>}
      </header>

      <main className="main-content">
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">FRESH MARKET · SMART ORDER</span>
            <h1>新鮮直送，<em>預購更便利。</em></h1>
            <p>一次選購多個攤位商品，到市場依攤取貨、現場付款。</p>
          </div>
          <div className="hero-art" aria-hidden="true"><span>🥬</span><span>🍊</span><span>🥕</span></div>
        </section>

        {notice && <div className="notice"><Check size={17} />{notice}<button onClick={() => setNotice("")} aria-label="關閉"><X size={16} /></button></div>}
        {error && <div className="error-banner">{error}<button onClick={() => setError("")} aria-label="關閉"><X size={16} /></button></div>}

        {!user ? (
          <AuthPanel onAuthenticated={onAuthenticated} onError={setError} />
        ) : (
          <div className="workspace">
            <section className="welcome-row">
              <div><span className="eyebrow">PERSONAL WORKSPACE</span><h2>您好，歡迎回來</h2><p>請依照您的帳號權限使用下列服務。</p></div>
              <span className="role-badge">{user.roles.map(roleLabel).join(" · ")}</span>
            </section>
            <div className="workspace-grid">
              <section className="panel">
                <div className="panel-heading"><span className="panel-icon"><Store size={20} /></span><div><h3>攤販服務</h3><p>申請成為合作攤販</p></div></div>
                <VendorApplicationPanel token={token} isVendor={roles.has("vendor")} onNotice={setNotice} onError={setError} />
              </section>
              {roles.has("admin") && (
                <>
                  <section className="panel admin-panel">
                    <div className="panel-heading"><span className="panel-icon"><ClipboardList size={20} /></span><div><h3>攤販申請審核</h3><p>管理待審核的合作攤販申請</p></div></div>
                    <AdminApplications token={token} onError={setError} onNotice={setNotice} />
                  </section>
                  <section className="panel admin-panel">
                    <div className="panel-heading"><span className="panel-icon"><Store size={20} /></span><div><h3>商品分類</h3><p>新增分類、調整顯示順序及上下架</p></div></div>
                    <AdminCategories token={token} onError={setError} onNotice={setNotice} />
                  </section>
                </>
              )}
            </div>
            {roles.has("vendor") && (
              <section className="panel vendor-products-panel">
                <div className="panel-heading"><span className="panel-icon"><Leaf size={20} /></span><div><h3>自家商品管理</h3><p>新增商品、修改售價、上下架與管理圖片</p></div></div>
                <VendorProductsPanel token={token} onError={setError} onNotice={setNotice} />
              </section>
            )}
            <section className="coming-soon">
              <div className="coming-icon">🧺</div><div><strong>商品選購與訂單服務</strong><p>跨攤購物車、分攤訂單及 QR Code 取貨功能正在開發中。</p></div>
              <span className="coming-tag">開發中</span>
            </section>
          </div>
        )}
      </main>
      <footer><span>市場蔬果智慧預購暨分攤取貨系統</span><span>內部網路服務 · v0.1</span></footer>
    </div>
  );
}

function roleLabel(role: string) {
  return ({ member: "會員", vendor: "攤販", admin: "管理員" } as Record<string, string>)[role] ?? role;
}

function AuthPanel({ onAuthenticated, onError }: { onAuthenticated: (token: string) => Promise<void>; onError: (message: string) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [memberName, setMemberName] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    onError("");
    try {
      if (mode === "register") {
        await api("/api/v1/auth/register", undefined, {
          method: "POST",
          body: JSON.stringify({ phone, password, member_name: memberName }),
        });
      }
      const result = await api<{ access_token: string }>("/api/v1/auth/login", undefined, {
        method: "POST",
        body: JSON.stringify({ phone, password }),
      });
      await onAuthenticated(result.access_token);
    } catch (err) {
      onError(err instanceof Error ? err.message : "登入失敗");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="auth-card">
      <div className="auth-intro"><span className="eyebrow">MEMBER ACCESS</span><h2>{mode === "login" ? "會員登入" : "建立會員帳號"}</h2><p>使用手機號碼登入，即可開始使用市場預購服務。</p></div>
      <div className="auth-tabs"><button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>登入</button><button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>註冊會員</button></div>
      <form onSubmit={submit} className="form-stack">
        {mode === "register" && <label>會員姓名<input required maxLength={100} value={memberName} onChange={e => setMemberName(e.target.value)} placeholder="請輸入姓名" /></label>}
        <label>手機號碼<input required minLength={8} maxLength={20} inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="例如 0912345678" /></label>
        <label>密碼<input required minLength={mode === "register" ? 10 : 1} maxLength={128} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === "register" ? "至少 10 個字元" : "請輸入密碼"} /></label>
        <button className="button button-primary button-wide" disabled={busy}>{busy ? "處理中…" : mode === "login" ? "登入系統" : "註冊並登入"}<ArrowRight size={18} /></button>
      </form>
      <p className="form-hint"><ShieldCheck size={14} />密碼經安全雜湊處理，不會以明碼儲存。</p>
    </section>
  );
}

function VendorApplicationPanel({ token, isVendor, onNotice, onError }: { token: string; isVendor: boolean; onNotice: (message: string) => void; onError: (message: string) => void }) {
  const [items, setItems] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api<Application[]>("/api/v1/vendor-applications/me", token)
      .then(data => { if (!cancelled) setItems(data); })
      .catch(err => { if (!cancelled) onError(err instanceof Error ? err.message : "無法讀取申請狀態"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, reloadKey, onError]);

  if (loading) return <p className="muted">正在讀取申請狀態…</p>;
  const hasPending = items.some(item => item.status === "pending");
  const hasApproved = items.some(item => item.status === "approved");

  return <>
    {isVendor && <div className="status-card success-card"><Check size={18} /><span>此帳號已取得攤販資格，攤販工作台將於下一階段開放。</span></div>}
    {items.map(item => (
      <article className="application-item" key={item.id}>
        <div className="application-top"><div><strong>{item.vendor_name}</strong><small>申請編號 #{item.id} · 攤位 ID {item.stall_id}</small></div><span className={`status-pill status-${item.status}`}>{({ pending: "待審核", approved: "已核准", rejected: "已退回" } as Record<string, string>)[item.status] ?? item.status}</span></div>
        {item.review_note && <p className="review-note">審核備註：{item.review_note}</p>}
      </article>
    ))}
    {!isVendor && !hasPending && !hasApproved && <VendorApplicationForm token={token} onNotice={onNotice} onError={onError} onSubmitted={() => setReloadKey(key => key + 1)} />}
  </>;
}

function VendorApplicationForm({ token, onNotice, onError, onSubmitted }: { token: string; onNotice: (message: string) => void; onError: (message: string) => void; onSubmitted: () => void }) {
  const [stallId, setStallId] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [description, setDescription] = useState("");
  const [stalls, setStalls] = useState<StallOption[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<StallOption[]>("/api/v1/stalls", token)
      .then(setStalls)
      .catch(err => onError(err instanceof Error ? err.message : "無法讀取攤位資料"));
  }, [token, onError]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    onError("");
    try {
      await api("/api/v1/vendor-applications", token, {
        method: "POST",
        body: JSON.stringify({
          stall_id: Number(stallId),
          vendor_name: vendorName,
          contact_name: contactName,
          contact_phone: contactPhone,
          description: description || null,
        }),
      });
      onNotice("攤販申請已送出，請等待管理員審核。");
      onSubmitted();
      setVendorName(""); setContactName(""); setContactPhone(""); setDescription("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "申請送出失敗");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form-stack compact-form" onSubmit={submit}>
      <label>申請攤位<select required value={stallId} onChange={e => setStallId(e.target.value)}><option value="">請選擇營業攤位</option>{stalls.map(stall => <option key={stall.id} value={stall.id}>{stall.stall_code} · {stall.stall_name || "未命名攤位"}（{stall.location_text}）</option>)}</select>{stalls.length === 0 && <small className="field-hint">目前沒有可申請的攤位，請洽市場管理單位。</small>}</label>
      <label>攤商名稱<input required maxLength={100} value={vendorName} onChange={e => setVendorName(e.target.value)} placeholder="例如：○○蔬果行" /></label>
      <div className="form-two"><label>聯絡人<input required maxLength={50} value={contactName} onChange={e => setContactName(e.target.value)} placeholder="聯絡人姓名" /></label><label>聯絡電話<input required minLength={8} maxLength={20} value={contactPhone} onChange={e => setContactPhone(e.target.value)} placeholder="手機或市話" /></label></div>
      <label>營業項目／備註<textarea rows={3} maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} placeholder="簡單介紹販售品項（選填）" /></label>
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "送出中…" : "送出攤販申請"}<ArrowRight size={17} /></button>
      <p className="form-hint">申請送出後，需經管理員審核通過才能使用攤販功能。</p>
    </form>
  );
}

function AdminCategories({ token, onError, onNotice }: { token: string; onError: (message: string) => void; onNotice: (message: string) => void }) {
  const [items, setItems] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [drafts, setDrafts] = useState<Record<number, { category_name: string; sort_order: string }>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await api<Category[]>("/api/v1/admin/categories", token));
    } catch (err) {
      onError(err instanceof Error ? err.message : "無法讀取商品分類");
    }
  }, [token, onError]);
  useEffect(() => { void load(); }, [load]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    onError("");
    try {
      await api<Category>("/api/v1/admin/categories", token, {
        method: "POST",
        body: JSON.stringify({ category_name: name, sort_order: Number(sortOrder) }),
      });
      setName("");
      setSortOrder("0");
      onNotice("商品分類已新增");
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "新增分類失敗");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item: Category) => {
    try {
      await api(`/api/v1/admin/categories/${item.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "更新分類失敗");
    }
  };

  const update = async (item: Category) => {
    const draft = drafts[item.id] ?? { category_name: item.category_name, sort_order: String(item.sort_order) };
    try {
      await api(`/api/v1/admin/categories/${item.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ category_name: draft.category_name, sort_order: Number(draft.sort_order) }),
      });
      onNotice("分類資料已更新");
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "更新分類失敗");
    }
  };

  return <div className="category-manager">
    <form className="category-create" onSubmit={create}>
      <label>分類名稱<input required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="例如：根莖類" /></label>
      <label>排序<input type="number" min="0" max="10000" value={sortOrder} onChange={e => setSortOrder(e.target.value)} /></label>
      <button className="button button-primary button-small" disabled={busy}><Plus size={15} />新增分類</button>
    </form>
    {items.length === 0 ? <div className="empty-state"><strong>尚無商品分類</strong></div> : <div className="category-list">{items.map(item => (
      <div className="category-row" key={item.id}>
        <input aria-label={`${item.category_name}分類名稱`} value={drafts[item.id]?.category_name ?? item.category_name} onChange={e => setDrafts(current => ({ ...current, [item.id]: { category_name: e.target.value, sort_order: current[item.id]?.sort_order ?? String(item.sort_order) } }))} />
        <input aria-label={`${item.category_name}排序`} type="number" min="0" max="10000" value={drafts[item.id]?.sort_order ?? String(item.sort_order)} onChange={e => setDrafts(current => ({ ...current, [item.id]: { category_name: current[item.id]?.category_name ?? item.category_name, sort_order: e.target.value } }))} />
        <span className={`status-pill ${item.is_active ? "status-approved" : "status-rejected"}`}>{item.is_active ? "上架" : "停用"}</span>
        <button className="button button-ghost button-small" onClick={() => void update(item)}><Check size={14} />儲存</button>
        <button className="button button-ghost button-small" onClick={() => void toggle(item)}>{item.is_active ? <EyeOff size={15} /> : <Eye size={15} />}{item.is_active ? "停用" : "啟用"}</button>
      </div>
    ))}</div>}
  </div>;
}

function VendorProductsPanel({ token, onError, onNotice }: { token: string; onError: (message: string) => void; onNotice: (message: string) => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [imageBusyId, setImageBusyId] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [productName, setProductName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("");
  const [minQuantity, setMinQuantity] = useState("1");
  const [quantityStep, setQuantityStep] = useState("1");

  const load = useCallback(async () => {
    try {
      const [productRows, categoryRows] = await Promise.all([
        api<Product[]>("/api/v1/vendor/products", token),
        api<Category[]>("/api/v1/categories"),
      ]);
      setProducts(productRows);
      setCategories(categoryRows);
    } catch (err) {
      onError(err instanceof Error ? err.message : "無法讀取商品資料");
    } finally {
      setLoading(false);
    }
  }, [token, onError]);
  useEffect(() => { void load(); }, [load]);

  const resetForm = () => {
    setEditingId(null); setCategoryId(""); setProductName(""); setDescription("");
    setPrice(""); setUnit(""); setMinQuantity("1"); setQuantityStep("1");
  };

  const edit = (product: Product) => {
    setEditingId(product.id);
    setCategoryId(product.category_id ? String(product.category_id) : "");
    setProductName(product.product_name);
    setDescription(product.description ?? "");
    setPrice(product.price);
    setUnit(product.unit);
    setMinQuantity(product.min_quantity);
    setQuantityStep(product.quantity_step);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    onError("");
    const payload = {
      category_id: categoryId ? Number(categoryId) : null,
      product_name: productName,
      description: description || null,
      price,
      unit,
      min_quantity: minQuantity,
      quantity_step: quantityStep,
    };
    try {
      await api(editingId ? `/api/v1/vendor/products/${editingId}` : "/api/v1/vendor/products", token, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      onNotice(editingId ? "商品資料已更新" : "商品已新增");
      resetForm();
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "儲存商品失敗");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (product: Product) => {
    try {
      await api(`/api/v1/vendor/products/${product.id}/availability`, token, {
        method: "PATCH",
        body: JSON.stringify({ is_available: !product.is_available }),
      });
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "更新商品狀態失敗");
    }
  };

  const uploadImage = async (product: Product, file?: File) => {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    form.append("alt_text", product.product_name);
    setImageBusyId(product.id);
    try {
      await api(`/api/v1/vendor/products/${product.id}/images`, token, { method: "POST", body: form });
      onNotice("商品圖片已上傳");
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "圖片上傳失敗");
    } finally {
      setImageBusyId(null);
    }
  };

  const deleteImage = async (product: Product, image: ProductImage) => {
    if (!window.confirm("確定刪除這張商品圖片？")) return;
    try {
      await api(`/api/v1/vendor/products/${product.id}/images/${image.id}`, token, { method: "DELETE" });
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "刪除圖片失敗");
    }
  };

  return <div className="vendor-products-content">
    <form className="form-stack product-form" onSubmit={save}>
      <div className="product-form-title"><strong>{editingId ? "編輯商品" : "新增商品"}</strong>{editingId && <button className="text-button" type="button" onClick={resetForm}>取消編輯</button>}</div>
      <div className="form-two"><label>商品名稱<input required maxLength={150} value={productName} onChange={e => setProductName(e.target.value)} /></label><label>商品分類<select value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">未分類</option>{categories.map(category => <option key={category.id} value={category.id}>{category.category_name}</option>)}</select></label></div>
      <div className="form-three"><label>售價<input required type="number" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} placeholder="0.00" /></label><label>單位<input required maxLength={20} value={unit} onChange={e => setUnit(e.target.value)} placeholder="斤、把、盒" /></label><label>起訂量<input required type="number" min="0.001" step="0.001" value={minQuantity} onChange={e => setMinQuantity(e.target.value)} /></label></div>
      <label>每次增加數量<input required type="number" min="0.001" step="0.001" value={quantityStep} onChange={e => setQuantityStep(e.target.value)} /></label>
      <label>商品說明<textarea rows={2} maxLength={4000} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <button className="button button-primary" disabled={busy}>{busy ? "儲存中…" : editingId ? "儲存商品修改" : "新增商品"}<ArrowRight size={16} /></button>
    </form>

    <div className="vendor-product-list">
      <div className="section-subheading"><strong>我的商品</strong><span>{products.length} 項</span></div>
      {loading ? <p className="muted">正在載入商品…</p> : products.length === 0 ? <div className="empty-state"><strong>目前還沒有商品</strong><span>新增商品後會出現在這裡。</span></div> : products.map(product => (
        <article className="vendor-product-card" key={product.id}>
          <div className="vendor-product-main"><div><strong>{product.product_name}</strong><span>{product.price} 元／{product.unit}</span><small>起訂 {product.min_quantity} · 每次增加 {product.quantity_step}</small></div><span className={`status-pill ${product.is_available ? "status-approved" : "status-rejected"}`}>{product.is_available ? "上架中" : "已下架"}</span></div>
          {product.description && <p className="application-description">{product.description}</p>}
          {product.images.length > 0 && <div className="product-image-list">{product.images.map(image => <div className="product-image-item" key={image.id}><img src={image.image_path} alt={image.alt_text || product.product_name} /><button className="image-delete-button" type="button" aria-label="刪除商品圖片" onClick={() => void deleteImage(product, image)}><Trash2 size={14} /></button></div>)}</div>}
          <div className="product-actions"><button className="button button-ghost button-small" onClick={() => edit(product)}><Pencil size={14} />編輯</button><button className="button button-ghost button-small" onClick={() => void toggle(product)}>{product.is_available ? <EyeOff size={14} /> : <Eye size={14} />}{product.is_available ? "下架" : "上架"}</button><label className="button button-ghost button-small image-upload-button"><ImagePlus size={14} />{imageBusyId === product.id ? "上傳中…" : "新增圖片"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={imageBusyId === product.id} onChange={e => { void uploadImage(product, e.target.files?.[0]); e.currentTarget.value = ""; }} /></label></div>
        </article>
      ))}
    </div>
  </div>;
}

function AdminApplications({ token, onError, onNotice }: { token: string; onError: (message: string) => void; onNotice: (message: string) => void }) {
  const [items, setItems] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<Application[]>("/api/v1/admin/vendor-applications", token);
      setItems(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : "無法讀取申請列表");
    } finally {
      setLoading(false);
    }
  }, [token, onError]);

  useEffect(() => { void load(); }, [load]);

  const review = async (item: Application, approved: boolean) => {
    if (!approved && !notes[item.id]?.trim()) {
      onError("退回申請時請填寫原因");
      return;
    }
    setBusyId(item.id);
    onError("");
    try {
      await api(`/api/v1/admin/vendor-applications/${item.id}/review`, token, {
        method: "POST",
        body: JSON.stringify({ approved, note: notes[item.id] || null }),
      });
      onNotice(approved ? `已核准「${item.vendor_name}」` : `已退回「${item.vendor_name}」`);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "審核操作失敗");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <p className="muted">正在載入申請資料…</p>;
  if (items.length === 0) return <div className="empty-state"><ClipboardList size={25} /><strong>目前沒有申請資料</strong><span>新申請會顯示在這裡。</span><button className="text-button" onClick={() => void load()}>重新整理</button></div>;

  return <div className="application-list">
    {items.map(item => (
      <article className="application-item" key={item.id}>
        <div className="application-top"><div><strong>{item.vendor_name}</strong><small>申請編號 #{item.id} · 攤位 ID {item.stall_id}</small></div><span className={`status-pill status-${item.status}`}>{({ pending: "待審核", approved: "已核准", rejected: "已退回" } as Record<string, string>)[item.status] ?? item.status}</span></div>
        <div className="application-meta"><span>聯絡人：{item.contact_name}</span><span>電話：{item.contact_phone}</span></div>
        {item.description && <p className="application-description">{item.description}</p>}
        {item.status === "pending" ? <>
          <textarea rows={2} value={notes[item.id] ?? ""} onChange={e => setNotes(prev => ({ ...prev, [item.id]: e.target.value }))} placeholder="審核備註（退回時建議填寫原因）" />
          <div className="review-actions"><button className="button button-approve" disabled={busyId === item.id} onClick={() => void review(item, true)}><Check size={16} />核准</button><button className="button button-reject" disabled={busyId === item.id} onClick={() => void review(item, false)}><X size={16} />退回</button></div>
        </> : item.review_note && <p className="review-note">審核備註：{item.review_note}</p>}
      </article>
    ))}
  </div>;
}

