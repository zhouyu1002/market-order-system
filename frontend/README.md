# Frontend

React + TypeScript + Vite 共用前端，依登入角色顯示可使用的功能。第一階段已建立會員登入／註冊、攤販申請及管理員審核介面；後續再擴充導覽機商品選購、攤販訂單工作台及 QR Code 取貨。

## 開發
```bash
cd frontend
npm install
npm run dev
```

Vite 開發伺服器會將 `/api` 與 `/health` 轉送至 `http://127.0.0.1:8000`。若 API 位址不同，可設定 `VITE_API_BASE_URL`。

## 安全注意
目前 MVP 將短期 access token 放在 `sessionStorage`，分頁關閉後即清除。正式上線前應改為 HttpOnly、Secure、SameSite Cookie，並加入 CSRF 防護、登入限速及閒置登出。不得將此開發版直接視為正式上線版本。
