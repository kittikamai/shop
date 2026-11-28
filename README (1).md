# ค้นหาสินค้า

Product search web app with an interactive graph, buy-together suggestions and a cart.
จัดทำโดย เฟย

The app runs on **GitHub Pages**. It reads live product data from a **private Google Sheet** through a small **Google Apps Script**, so the sheet and its link are never public.

```
Customer ──► yourname.github.io/repo  ──►  Apps Script (runs as you)  ──►  private Google Sheet
```

## Files

| File | What it is |
|---|---|
| `index.html` | The app |
| `config.js` | Settings: paste your Apps Script URL here |
| `data.json` | Backup copy of the products, used until the Apps Script is connected or if it can't be reached |
| `images.json`, `img/` | Product photos (empty for now) |
| `assets/` | Logo files: `logo.svg`/`logo.png` (light backgrounds), `logo-white.*` (dark backgrounds), `logo-mark.*` (icon only, used for the browser tab and phone home screen) |
| `apps-script/Code.gs` | Code to paste into Google Apps Script. It does **not** run on GitHub |
| `order.html` | Customer's order page: status, payment QR, slip upload, chat with the shop |
| `admin.html` | Shop's page: check, change, approve orders and chat with customers |
| `fb.js`, `order.css` | Firebase code and styles shared by the order pages |
| `firebase/database.rules.json` | Security rules: paste into Firebase. They decide who can read and change orders |
| `esp32/OrderBell/OrderBell.ino` | ESP32 bell that beeps when an order or message arrives |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are |

---

## Step 1: Put the app on GitHub Pages

1. On github.com, click **New repository**, give it a name (e.g. `shop-search`), choose **Public**, and click **Create repository**.
2. Click **uploading an existing file**, drag in **all files and folders** from this zip, then click **Commit changes**.
3. Go to **Settings → Pages**. Under *Build and deployment*, set **Source: Deploy from a branch**, **Branch: main**, folder **/ (root)**, then click **Save**.
4. After 1–2 minutes your app is live at `https://YOUR-USERNAME.github.io/shop-search/`.

At this point the app works using `data.json`.

## Step 2: Connect your private Google Sheet

1. Upload your xlsx to Google Drive, open it, and choose **File → Save as Google Sheets**. From now on, edit this Google Sheet. Keep the sheet names `สินค้า` and `กลุ่ม` and the column headers unchanged.
2. Leave the sheet's sharing as **Restricted** (private).
3. Copy the sheet ID from its address: `https://docs.google.com/spreadsheets/d/`**`THIS_PART`**`/edit`
4. Go to [script.google.com](https://script.google.com) → **New project**. Delete what's there, paste everything from `apps-script/Code.gs`, and save.
5. Click **Project Settings ⚙ → Script properties → Add script property**: Property `SHEET_ID`, Value = the ID from step 3. Save.
6. Back in the editor, choose the function **testBuild** and click **Run**. Allow access when Google asks. The log should say something like `466 groups, 9925 products`.
7. Click **Deploy → New deployment → ⚙ → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone
   
   Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## Step 3: Tell the app to use the live data

On GitHub, open `config.js` → ✏️ **Edit**, paste the URL, and click **Commit changes**:

```js
DATA_URL: "https://script.google.com/macros/s/XXXXXXXX/exec",
```

The app now shows **ข้อมูล ณ …** (data as of …) in the top bar, and price or product changes in the sheet appear within about 5 minutes.

---

## Everyday use

- **Change prices or products:** just edit the Google Sheet. Customers see it within 5 minutes. To show it immediately, open the Apps Script and run **clearCache**.
- **Change the Apps Script code later:** use **Deploy → Manage deployments → ✏️ → Version: New version**. This keeps the same URL.
- **Hide a product:** set its `status` to `hide`.
- **Wood prices:** when `QTY2_RATE` is above 0, price = `QTY2_RATE × quantity × PRICE_3`.

## หน้าจอมือถือ / Phone layout

On phones (screens up to 720 px wide) the app shows:
- **ค้นหา**: results as a list right under the search box, so they stay visible above the keyboard. Tap **+** to add to the cart; it becomes **− 2 +**. Group chips above the list filter by group. Tap a row to see its details.
- **หมวดหมู่**: every product group, sorted by category (ไม้จริง, ประปา, สี …).
- **แผนผัง**: the graph, with shorter labels and fewer dots so they don't overlap, plus the product cards under it.
- **ตะกร้า**: the cart, full screen.

The phone's **Back** button now closes whatever is open (cart, product, order form, map, receipt) instead of leaving the app. Computers and tablets keep the graph layout as before.

### โหมดร้าน / Shop mode

**ปิดการขาย**, **ส่วนลด**, **พิมพ์ซ้ำ** and **สรุปการขาย** are hidden from customers. To show them on your own phone or computer, open the shop link once with `?shop=1` at the end, e.g. `https://kittikamai.github.io/shop/?shop=1`. The device remembers it. Use `?shop=0` to turn it off again. Do this on every device you use for selling.

## พิมพ์ใบเสร็จ / Printing receipts

The cart has a **🧾 ปิดการขาย · พิมพ์ใบเสร็จ** button. It shows a preview of the receipt and prints it on a 58mm Bluetooth thermal printer (e.g. MP58-09). Printing works from an **Android phone or tablet using Chrome**, through the free **RawBT** app.

**Which printer app?** Set `PRINT_VIA` in `config.js`:
- `"share"` (default): **พิมพ์** opens the phone's share menu with the receipt picture. Choose your printer app, e.g. **YAEN Receipt**, and print it there. Works on iPhone and Android. If the app isn't in the share menu, tap **บันทึกรูป** and open the picture from inside the printer app.
- `"rawbt"`: sends straight to RawBT on Android, with no extra tap. The setup steps below are for this option.

**One-time setup on the Android phone**
1. Turn on the printer → phone **Settings → Bluetooth** → pick the printer (often `MP58`, `MTP-II`, `RPP02N` or `Printer001`) → PIN `0000` or `1234`.
2. Install **RawBT** from the Play Store. Open it → **Settings → Connection: Bluetooth** → choose the printer. Set **paper width 58mm** and driver **ESC/POS**. Tap **Test print**.
3. On GitHub, edit `config.js` → `RECEIPT`: shop name, address, phone, tax ID, footer. Commit.
4. Open the app in Chrome, add items, tap **พิมพ์ใบเสร็จ → 🖨 พิมพ์**. The first time, Android asks which app to open: choose **RawBT** → **Always**.

**How it works**
- Thai text is drawn as a picture (384 dots wide), because the printer has no Thai font.
- Bill numbers look like `691127-001` (Buddhist year, month, day, running number) and restart every day. They are counted on each phone separately.
- Items marked **สอบถามราคา** can be given a price in the receipt window. That price is used for this receipt only.
- **ส่วนลด** in the cart: type baht (`50`) or percent (`5%`). It shows on the receipt as รวมเป็นเงิน / ส่วนลด / รวมทั้งสิ้น, and is cleared with the cart. After printing, the cart is emptied automatically.
- **QR at the bottom of the bill:** upload your payment QR picture as `assets/qr.png` and fill in `PAYEE_NAME` (and `PAYEE_NOTE` if you like) in `config.js`. The bill then shows the QR, the payee name and the amount to pay.
- **รับเงินมา** is optional; when filled in, the receipt shows the change (เงินทอน).
- **พิมพ์ซ้ำใบล่าสุด** in the cart prints the last receipt again, marked *(สำเนา)*.
- On iPhone or a computer the **พิมพ์** button is hidden; use **บันทึกรูป** to save the receipt as a picture and send it to the customer (e.g. on LINE).

**If nothing prints:** check RawBT is installed and its own test print works; turn the printer off and on; make sure no other phone is connected to the printer.

## สั่งซื้อออนไลน์ (Firebase): online orders with chat

Customers tap **สั่งซื้อออนไลน์** in the cart. The order goes to Firebase, your ESP32 beeps, you check it on `admin.html`, and the customer sees your answer within about a second on their order page.

```
Customer: สั่งซื้อออนไลน์ → order.html?id=…  (waiting)
   ESP32 beeps · you open admin.html
You: อนุมัติ → customer sees QR + amount       (approved)
  or ขอแก้ไข + message → customer taps ยืนยันตามที่ร้านแก้ไข → (approved)
Customer: scans QR, attaches slip              (paid)   ESP32 beeps
You: check slip → ยืนยันรับเงินแล้ว              (done)
Chat works on both pages the whole time.
```

### One-time setup (about 20 minutes, free Spark plan, no credit card)

1. **Create the project.** Go to [console.firebase.google.com](https://console.firebase.google.com) → **Add project** (e.g. `sudtay-shop`). Google Analytics is not needed.
2. **Database.** **Build → Realtime Database → Create database** → location **Singapore (asia-southeast1)** → start in **locked mode**.
3. **Rules.** In the database's **Rules** tab, delete everything, paste all of `firebase/database.rules.json`, and click **Publish**.
4. **Logins.** **Build → Authentication → Get started**, then turn on:
   - **Anonymous**: customers order without making an account.
   - **Email/Password**: for you and the ESP32.
5. **Your shop account.** **Authentication → Users → Add user**, e.g. `you@gmail.com` and a strong password. Copy its **User UID**.
6. **Make yourself admin.** **Realtime Database → Data**, hover the top line → **+**. Name `admins`, then inside it add Name = *your User UID*, Value = `true`. The result looks like `admins / Xy12…: true`.
7. **ESP32 account (optional).** Add another user, e.g. `bell@yourshop.com`. In **Data**, add `devices / <its UID> : true`. This account can only see that something is waiting. It cannot read names, phone numbers or orders.
8. **Connect the website.** **Project settings ⚙ → General → Your apps → Web (`</>`)** → register the app (no Hosting needed). Copy `apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId` into `FIREBASE` in `config.js` and commit. These values are meant to be public; the rules keep the data safe.
9. **Allow your website.** **Authentication → Settings → Authorized domains → Add domain**: `YOUR-USERNAME.github.io`.
10. **Test.** Open the shop, add an item, tap **สั่งซื้อออนไลน์**, then open `https://YOUR-USERNAME.github.io/REPO/admin.html` and log in with the account from step 5.

### Everyday use

- **จัดส่ง (delivery)** shows greyed out with *ยังไม่เปิดให้บริการ*, so customers can only choose **รับที่ร้าน**. When you start delivering, set `DELIVERY: true` in `config.js` → `ORDER`; customers can then pick it and type an address. You can change the wording with `DELIVERY_OFF_TEXT`.
- Keep `admin.html` open on your phone and tap **เปิดเสียงแจ้งเตือน** once, so it beeps and shows a notification for new orders. Add it to the home screen for one-tap access.
- **ต้องดู** lists everything waiting for you. Opening an order clears its alert, and the ESP32 LED goes off.
- Edit quantity or price in the item list, add an item, and use **ค่าส่ง (+) / ส่วนลด (−)**. Items marked **ต้องใส่ราคา** need a price before you can approve.
- What you type in the chat box is sent with the button you press, e.g. type "สีนี้หมด เปลี่ยนเป็นสีขาวได้ไหม" and press **ขอแก้ไข**.
- **สลิปไม่ถูกต้อง · ขอใหม่** sends the customer back to the payment step with your message.
- Slips are stored as small JPEGs (about 100–300 KB) in the database. The free plan holds 1 GB, roughly 5,000 slips. Delete old finished orders with **ลบคำสั่งซื้อนี้** to free space. Tap a slip to save it to your phone first if you need to keep it.
- Customers find their orders again under **คำสั่งซื้อของฉัน** in the cart (same phone and browser), or by opening the order link on any device.

### Privacy and safety

- Anyone with an order's link can see that order and chat on it. The link contains a random 20-character ID that can't be guessed, and order lists are only visible to admins.
- Customers cannot change prices, totals or status, except to accept your change, send a slip, or cancel before paying. The rules in `firebase/database.rules.json` enforce this.
- The cart's **ปิดการขาย**, **ส่วนลด** and **สรุปการขาย** are still visible to customers on the public site, as they were before.

### ESP32 order bell

`esp32/OrderBell/OrderBell.ino` beeps when something arrives: 3 short beeps for a new order, 2 long for a slip, 1 short for a chat message. The LED stays on while anything is waiting, and it reminds you every 60 seconds. Press the board's **BOOT** button to silence reminders until the next new event.

1. Arduino IDE → **Boards Manager** → install **esp32 by Espressif**. **Library Manager** → install **ArduinoJson** (v7).
2. Wire an **active buzzer**: + to GPIO **25**, − to **GND**. The LED and button already on the board are used.
3. Fill in the Wi-Fi name and password, `API_KEY`, `DATABASE_URL` and the ESP32 account from step 7 at the top of the sketch. Upload, then open **Serial Monitor (115200)** and you should see `Listening to inbox…`.

The sketch connects to Firebase without checking its certificate (`setInsecure`), to keep it simple. That is why it uses the separate low-power account from step 7.

## display_name

The `สินค้า` sheet has a `display_name` column with a clearer name for customers (e.g. `ไม้เต็ง1.5x20x12.00ม.` → `ไม้เต็ง หนา 1 1/2 นิ้ว x กว้าง 20 นิ้ว x ยาว 12 ม.`). The app shows `display_name` everywhere, including on receipts, and falls back to `NAME` when it's empty. Search finds a product by **either** name. The product window also shows the original name as *ชื่อในระบบ*.

After adding the column to your Google Sheet, paste the new `apps-script/Code.gs` into Apps Script and deploy a **new version** (Deploy → Manage deployments → ✏️ → Version: New version), then run **clearCache**.

## What's private and what's public

- **Private:** your Google Sheet, its link and ID (stored only in Apps Script properties), and every column the app doesn't use (PRICE_1, PRICE_2, PRICE_4, stock, sales dates, hidden products).
- **Public:** the product data the app shows (CODE, NAME, display_name, PRICE_3, QTY2_RATE, unit, groups and their descriptions). A customer's browser has to receive this to display it.
- **`data.json` is public too,** because it's in the repository. It contains the same public columns only. Once the live data works, you can replace it with a newer copy, or delete it (then the app shows an error message if the Apps Script is ever down).

## Adding product photos

1. Name each photo after the product **CODE** (replace `/` with `_` and `*` with `+`, e.g. `ก0014/2*` → `ก0014_2+.jpg`) or after the exact **group name** (one photo for the whole group).
2. Resize them to about 800 px wide and upload them into the `img/` folder.
3. List them in `images.json`:

```json
{
  "p": { "ก0034": "img/ก0034.jpg" },
  "g": { "กาวลาเท็กซ์": "img/กาวลาเท็กซ์.jpg" }
}
```

On GitHub Pages, photos can also be full links (`https://...`) to images hosted elsewhere.
