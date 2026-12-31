# market-order-system

市場蔬果智慧預購暨分攤取貨系統（V1.0）

## 已確認決策
- 消費者以手機號碼 + 密碼登入。
- 攤販自行申請，管理員審核通過後啟用。
- 攤販自行維護商品。
- 庫存不做即時扣除；攤販接單時人工確認供貨。
- 消費者可跨攤販購物，各攤販分別接單、備貨、收款及交貨。
- 消費者取得一個總 QR Code；各攤販掃描後，只能確認自己的子訂單。
- 正式部署目標：市場內部 Ubuntu Server 24.04 LTS，導覽機、攤販平板及管理員電腦透過內部 Wi-Fi／LAN 連線。

## 技術基線
- Frontend：React + TypeScript（Vite）
- Backend：Python + FastAPI
- Database：PostgreSQL 16
- Realtime：WebSocket（後續階段）
- Deployment：Docker Compose + Nginx
- API prefix：`/api/v1`

## 專案目錄
```text
market-order-system/
├── backend/
│   ├── app/
│   │   ├── core/
│   │   ├── main.py
│   │   └── seed_admin.py
│   └── tests/
├── frontend/
├── database/
│   └── schema.sql
├── docs/
├── deploy/
│   └── docker-compose.yml
├── .env.example
└── README.md
```

## 目前已完成的後端基礎
- FastAPI 啟動入口及資料庫健康檢查。
- 手機號碼註冊、登入、伺服器端 JWT 撤銷登出及目前使用者查詢。
- 登入失敗限速：單一手機號碼 15 分鐘內錯誤 5 次後暫停 15 分鐘；嘗試表以伺服器 secret 計算的 HMAC key 識別手機號碼。
- 會員資料及多角色關聯（同一帳號可同時具有 member/vendor/admin）。
- 攤販申請、申請人狀態查詢、管理員申請列表、核准及附原因退回。
- 管理員商品分類管理；攤販商品新增、編輯、上下架及圖片上傳／刪除。
- 公開商品與分類瀏覽，只回傳上架商品；商品圖片存放於本機 Docker volume。
- 管理員初始角色建立指令（密碼由環境變數提供）。
- GitHub Pages 互動演示（會員跨攤購物、拆單、攤販取貨驗證及管理員畫面）；演示資料只存在瀏覽器 localStorage，不連接正式 API。
- 帳號及攤販流程 ORM 欄位、約束與預設值已對齊 PostgreSQL schema；API 匯入時不執行 `create_all`，Compose 啟動時先套用 Alembic migration。
- 基礎模型、角色隔離、登入限速、token 撤銷及攤販核准流程測試。

## 開發環境啟動

以下步驟適用於全新資料庫 volume。請先複製 `.env.example` 為根目錄 `.env`，並將資料庫密碼及 JWT secret 換成長且隨機的值。

```bash
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
```

確認 API 與資料庫正常後，建立第一位管理員（請替換成實際手機號碼及強密碼）：

```bash
docker compose --env-file .env -f deploy/docker-compose.yml run --rm \
  -e ADMIN_PHONE=0912345678 \
  -e ADMIN_PASSWORD='請換成至少12字元的強密碼' \
  api python -m app.seed_admin
```

API 文件：`http://伺服器位址:8000/docs`
健康檢查：`http://伺服器位址:8000/health`

## GitHub Pages 互動演示

推送至 `main` 或 `feature/m1-backend-foundation` 後，GitHub Actions 會建置互動演示並部署至 GitHub Pages。Repository Pages 發佈來源需設定為 **GitHub Actions**。部署網址為 `https://zhouyu1002.github.io/market-order-system/`。演示內容使用瀏覽器本機資料，只供畫面和流程展示，不是多人共用資料庫，也不會真的建立訂單或收款。

> 初始 schema 由 Alembic 套用 `database/schema.sql` 建立。既有完整 schema 會在首次 migration 時標記為 baseline；部分建立的 schema 會讓 API 啟動失敗，避免自動覆蓋資料。後續正式資料庫結構變更必須透過 Alembic migration。

## 重要業務規則
1. `orders` 是會員一次送出的主訂單；`vendor_orders` 是各攤販獨立子訂單。
2. 送單時由伺服器讀取商品現價並建立價格快照，不能信任前端傳入單價。
3. 一筆主訂單的拆單與明細寫入必須在同一個 DB transaction。
4. 攤販只能讀寫自己的 `vendor_orders`、商品及其明細。
5. 總 QR Code 是主訂單取貨憑證。掃描時後端依登入攤販身分定位其子訂單，不能讓 QR payload 指定任意 vendor/order。
6. QR payload 不放姓名、手機或金額；使用高熵隨機 token，資料庫只存 token hash，並設有效期限／撤銷機制。
7. 收款與交貨分開記錄。只有攤販確認已收款且已交貨，才可完成子訂單。
8. 商品採人工確認供貨；下單不代表攤販已接受，也不保證有貨。
9. 導覽機閒置登出及會員資料保護列為前台必要需求。
10. 所有時間以資料庫 UTC 儲存，前端顯示 Asia/Taipei。

## 狀態建議
- vendor application：`pending`, `approved`, `rejected`
- vendor：`active`, `suspended`
- product：`active`, `inactive`
- vendor order：`pending`, `accepted`, `preparing`, `ready`, `completed`, `rejected`, `cancelled`, `expired`
- payment：`unpaid`, `paid`
- pickup：`not_picked_up`, `picked_up`

主訂單狀態由子訂單狀態彙總，不由前端直接指定。

