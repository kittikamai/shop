// ค้นหาสินค้า — settings
window.APP_CONFIG = {
  // Paste your Apps Script web app URL here (it ends with /exec).
  // Leave it empty to use the copy of the data in data.json.
  DATA_URL: "https://script.google.com/macros/s/AKfycbxC3zRthwVivRR0ZO_OtX7UsFdo39PttBf99nmVRqKI1WmWXZOUU5nv-dKxuxUdak3M6A/exec",
  

  // Used when DATA_URL is empty or can't be reached.
  FALLBACK_URL: "data.json",

  // ยอดขาย → Google Sheet + สลิป → Google Drive, sent after every ปิดการขาย.
  // "" = use the same Apps Script as DATA_URL (normal). Set SALES_KEY in the Apps Script first.
  SALES_URL: "",

  // สั่งซื้อออนไลน์: where orders are sent to be priced and saved (the Apps Script works out every price
  // from the Sheet, so customers cannot change them). "" = use SALES_URL, or else DATA_URL (normal).
  ORDER_URL: "",

  // สั่งซื้อออนไลน์ (online orders + chat). Paste the values from Firebase console →
  // Project settings ⚙ → Your apps → Web app → "firebaseConfig". These values are safe to be public:
  // the security rules (firebase/database.rules.json) decide who can read and change orders.
  // Leave apiKey "" to hide the สั่งซื้อออนไลน์ button.
  FIREBASE: {
    apiKey: "AIzaSyAAdFtK2Y91rLbSDxKBXgvjA7eMWg2db7Q",
    authDomain: "kittikamai-shop.firebaseapp.com",
    databaseURL: "https://kittikamai-shop-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "kittikamai-shop",
    storageBucket: "kittikamai-shop.firebasestorage.app",
    messagingSenderId: "308227109119",
    appId: "1:308227109119:web:2e9030c194170d0a359cca",
  },
  ORDER: {
    PICKUP_TEXT: "รับที่ร้าน",             // first choice in "วิธีรับสินค้า"
    DELIVERY: false,                      // false = จัดส่ง shown greyed out and cannot be chosen (pickup only). true = customers can choose delivery
    DELIVERY_OFF_TEXT: "ยังไม่เปิดให้บริการ", // shown next to the greyed-out จัดส่ง
    INTRO: "ร้านจะตรวจรายการและตอบกลับในหน้านี้ภายในเวลาทำการ"  // shown above the order form
  },

  // How long a customer's browser reuses downloaded data before asking again.
  CACHE_MINUTES: 5,

  // Live prices: how often (seconds) an open page checks whether the Sheet has changed, and if so updates
  // prices on screen without reloading (the cart stays). Needs the new Apps Script + setupTrigger. 0 = off.
  LIVE_SECONDS: 60,

  // ใบเสร็จ (receipt) for the 58mm Bluetooth printer. Leave a line "" to leave it off the receipt.
  RECEIPT: {
    SHOP_NAME: "กิตติค้าไม้",
    ADDRESS: "",                          // e.g. "123 ม.4 ต.ในเมือง อ.เมือง จ.ขอนแก่น"
    PHONE: "",                            // e.g. "08x-xxx-xxxx"
    TAX_ID: "",                           // เลขประจำตัวผู้เสียภาษี (optional)
    TITLE: "ใบเสร็จรับเงิน",
    FOOTER: "กิตติค้าไม้ ขอบคุณครับ",
    LOGO: "",                             // e.g. "assets/shop-logo.png" — black on white prints best
    // ท้ายบิล: QR สำหรับโอนเงิน + ชื่อผู้รับ. Upload the QR picture to the assets folder with this name.
    PAYMENT_TITLE: "ชำระเงินด้วยการสแกน QR",
    QR_IMAGE: "assets/qr.png",            // "" = no QR
    PAYEE_NAME: "สืบพงษ์ พฤทธิพัฒนะพงศ์",
    PAYEE_NOTE: "สแกนจ่ายได้ทุกธนาคาร",                       // e.g. "พร้อมเพย์ 08x-xxx-xxxx" or "ธนาคาร... เลขที่บัญชี ..."
    // How the พิมพ์ button prints:
    //   "share" → opens the phone's share menu with the receipt picture; choose your printer app (e.g. YAEN Receipt). Works on iPhone and Android.
    //   "rawbt" → sends straight to the RawBT app (Android only, no extra tap).
    PRINT_VIA: "rawbt",
    FONT_SCALE: 0.75,                     // text size on the bill: 1 = large, 0.85 = medium, 0.75 = small
    PAPER_DOTS: 384,                      // 58mm paper = 384 dots. Use 576 for 80mm paper
    CLEAR_CART_AFTER_PRINT: true          // empty the cart right after printing
  }
};
