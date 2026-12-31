# API 規格（V1.0）

Base URL：`/api/v1`  
Content-Type：`application/json`  
時間格式：ISO 8601 UTC。前端顯示 Asia/Taipei。

## 認證
- 會員登入識別：手機號碼 + 密碼。
- 攤販與管理員亦使用手機號碼 + 密碼登入，角色由伺服器判定。
- 密碼雜湊使用 Argon2id 或 bcrypt。
- API 使用短效 JWT；資料庫只保存 SHA-256 token hash，登出會撤銷該 token。
- 同一手機號碼 15 分鐘內連續登入失敗 5 次後，暫停登入 15 分鐘；資料庫只保存以伺服器 secret 計算的 HMAC，不保存明碼手機號碼。
- 所有非公開 API 都需驗證身分及角色。

## 通用回應
成功：
```json
{"data": {}, "message": "ok"}
```
錯誤：
```json
{"error": {"code": "VALIDATION_ERROR", "message": "欄位資料不正確"}}
```

## Auth
| Method | Path | Role | 說明 |
|---|---|---|---|
| POST | `/auth/register` | public | 會員註冊 |
| POST | `/auth/login` | public | 手機號碼登入 |
| POST | `/auth/logout` | authenticated | 登出 |
| GET | `/auth/me` | authenticated | 目前登入者 |
| POST | `/auth/change-password` | authenticated | 修改密碼 |

會員註冊 request：
```json
{"phone":"09xxxxxxxx","password":"至少符合密碼政策","member_name":"王小明"}
```

登入 request：
```json
{"phone":"09xxxxxxxx","password":"********"}
```

## Vendor application
| Method | Path | Role | 說明 |
|---|---|---|---|
| POST | `/vendor-applications` | member | 送出攤販申請 |
| GET | `/vendor-applications/me` | member | 查詢自己的申請與審核狀態 |
| GET | `/admin/vendor-applications` | admin | 申請列表 |
| POST | `/admin/vendor-applications/{id}/review` | admin | 核准或退回申請；退回時必須填寫原因 |

## Public catalog / vendor products
| Method | Path | Role | 說明 |
|---|---|---|---|
| GET | `/categories` | public | 商品分類 |
| GET | `/vendors` | public | 可瀏覽攤販 |
| GET | `/products` | public | 商品列表，僅回傳上架商品 |
| GET | `/products/{id}` | public | 商品詳細資料 |
| GET | `/vendor/products` | vendor | 自家商品 |
| POST | `/vendor/products` | vendor | 新增商品 |
| PATCH | `/vendor/products/{id}` | vendor | 修改自家商品 |
| PATCH | `/vendor/products/{id}/availability` | vendor | 上下架 |
| DELETE | `/vendor/products/{id}` | vendor | 停用/軟刪除，不刪除歷史訂單 |
| GET | `/admin/categories` | admin | 管理全部分類 |
| POST | `/admin/categories` | admin | 新增商品分類 |
| PATCH | `/admin/categories/{id}` | admin | 修改分類名稱、排序或上下架 |
| POST | `/vendor/products/{id}/images` | owning vendor | 上傳商品圖片（JPEG、PNG、WebP，最多 5 MB） |
| DELETE | `/vendor/products/{id}/images/{image_id}` | owning vendor | 刪除自家商品圖片 |

商品金額與數量使用 NUMERIC/Decimal；API 以十進位字串回傳，例如 `"price":"32.50"`。圖片檔存於市場伺服器的本機 media volume，資料庫只保存 `/media/...` 路徑。攤販只能操作自己的商品及圖片；攤販身分一律由登入帳號查得，不接受前端傳入 `vendor_id` 作授權依據。

## Cart
| Method | Path | Role | 說明 |
|---|---|---|---|
| GET | `/cart` | member | 取得購物車 |
| POST | `/cart/items` | member | 加入商品 |
| PATCH | `/cart/items/{id}` | member | 修改數量 |
| DELETE | `/cart/items/{id}` | member | 移除商品 |
| DELETE | `/cart` | member | 清空購物車 |

## Orders
| Method | Path | Role | 說明 |
|---|---|---|---|
| POST | `/orders/checkout` | member | 建立主訂單並依攤販拆單 |
| GET | `/orders` | member | 自己的主訂單列表 |
| GET | `/orders/{order_id}` | owning member | 主訂單及子訂單狀態 |
| GET | `/orders/{order_id}/pickup-qr` | owning member | 取得總 QR Code payload |

Checkout request：
```json
{
  "items": [
    {"product_id": 101, "quantity": 2},
    {"product_id": 205, "quantity": 3}
  ]
}
```
伺服器必須重新讀取商品資料及現價，確認商品上架、數量符合 min_quantity/quantity_step，並在單一資料庫交易中建立 orders、vendor_orders、order_items、order_pickup_tokens。前端不得傳入可信任的 vendor_id、unit_price 或 subtotal。

## Vendor order operations
| Method | Path | Role | 說明 |
|---|---|---|---|
| GET | `/vendor/orders` | vendor | 僅自己的子訂單 |
| GET | `/vendor/orders/{id}` | owning vendor | 子訂單詳情 |
| POST | `/vendor/orders/{id}/accept` | owning vendor | 接單 |
| POST | `/vendor/orders/{id}/reject` | owning vendor | 拒單 |
| POST | `/vendor/orders/{id}/preparing` | owning vendor | 開始備貨 |
| POST | `/vendor/orders/{id}/ready` | owning vendor | 備貨完成 |
| POST | `/vendor/orders/{id}/pickup/scan` | owning vendor | 掃描總 QR，定位自己的子訂單 |
| POST | `/vendor/orders/{id}/pickup/complete` | owning vendor | 確認收款及交貨 |

取貨掃描 request：
```json
{"qr_token":"由總 QR Code 解出的隨機 token"}
```
伺服器以 token hash 查找主訂單，再依目前登入 vendor_id 查找該主訂單下的 vendor_order。若不存在、已過期、已撤銷、已拒單或已完成，回傳明確錯誤。不得接受 client 傳入 vendor_id 作為授權依據。

完成取貨 request：
```json
{"paid_amount": 250.00, "note": "現場現金收款"}
```
伺服器需確認目前子訂單屬於登入攤販、狀態為 ready，且金額合理；在同一 transaction 寫入 pickup_records、payment_status=paid、pickup_status=picked_up、status=completed。重複提交需回傳安全且一致的結果，不可重複建立收款紀錄。

## Admin
| Method | Path | Role | 說明 |
|---|---|---|---|
| GET | `/admin/dashboard` | admin | 營運摘要 |
| GET | `/admin/vendors` | admin | 攤販管理 |
| PATCH | `/admin/vendors/{id}/status` | admin | 啟用/停用 |
| GET | `/admin/members` | admin | 會員查詢 |
| GET | `/admin/orders` | admin | 全市場訂單查詢 |
| GET | `/admin/audit-logs` | admin | 稽核紀錄 |

## WebSocket
`/ws/vendor/orders`：攤販登入後連線，只推播該 vendor 的新訂單及狀態異動。  
`/ws/member/orders`：會員登入後連線，只推播該會員自己的訂單狀態。

## 狀態轉換
Vendor order：
- pending → accepted 或 rejected
- accepted → preparing
- preparing → ready
- ready → completed
- pending/accepted/preparing → cancelled（限規則允許的管理或攤販操作）
- ready → expired（逾時政策觸發）

所有狀態轉換由後端 service 驗證；不得讓 API 接受任意 status 字串直接更新。

