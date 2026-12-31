import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, ClipboardList, Leaf, LogOut, ShieldCheck, Store, UserRound, X } from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";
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

async function api<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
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
                <section className="panel admin-panel">
                  <div className="panel-heading"><span className="panel-icon"><ClipboardList size={20} /></span><div><h3>攤販申請審核</h3><p>管理待審核的合作攤販申請</p></div></div>
                  <AdminApplications token={token} onError={setError} onNotice={setNotice} />
                </section>
              )}
            </div>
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

