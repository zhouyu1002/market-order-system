# 資料模型與業務規則

## 核心關聯
- `users`：統一帳號；`user_roles` 管理 member/vendor/admin 多角色。一個人可同時是消費者及攤販。
- `members`：會員個人資料。
- `vendor_applications`：攤販申請與審核歷程。
- `vendors`：正式攤販主檔。
- `stalls`：市場攤位。
- `products`：商品屬於單一 vendor。
- `orders`：會員一次送出的主訂單。
- `vendor_orders`：依攤販拆分的獨立子訂單。
- `order_items`：子訂單商品快照。
- `order_pickup_tokens`：主訂單總 QR Code token hash。
- `pickup_records`：各攤販各自的付款與交貨紀錄。

## 總 QR Code 安全模型
1. checkout 成功後產生至少 128-bit CSPRNG 隨機 token。
2. QR Code 只編碼 token 或站內短網址，不包含會員個資。
3. DB 只保存 SHA-256(token)；明碼 token 僅在發放時回傳會員。
4. 掃描 API 由已登入攤販呼叫，後端從 session 取得 vendor_id。
5. 後端以 token 找到 parent order，再找該 vendor 的 vendor_order。
6. 一個總 QR 可供不同攤販分別掃描；每個 vendor_order 只能完成一次。
7. token 設定有效期限；必要時可由會員或管理員撤銷/重新產生。
8. 掃描成功不等於已付款；攤販仍需確認實收金額與交貨。

## 金額與重量
- `unit_price`、`quantity`、`subtotal` 使用 NUMERIC，不使用浮點數。
- 下單保存商品名稱、單價、單位快照。
- 若攤販實際秤重不同，更新 `actual_quantity` 與 `actual_amount`，並向消費者清楚顯示。
- 任何實際金額變更都應留下 order log。

## 會員與導覽機
- 導覽機閒置一段時間自動登出，建議初始值 120 秒。
- 不在瀏覽器長期保存密碼或長效 token。
- 登出時清除購物車頁面快取、訂單個資及 QR 畫面。
