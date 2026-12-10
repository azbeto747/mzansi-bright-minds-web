/**
 * Mzansi Bright Minds (Pty) Ltd (CIPC Reg: 2026/983654/07) — Cloudflare Worker
 * - POST /api/payfast/checkout : Validates cart, buyer email match, Pudo/Fastway courier,
 *                                builds signed Payfast payload + HMAC-signed PDF invoice token
 * - POST /api/payfast/itn      : Verifies Payfast ITN signature & server validation, generates
 *                                A4 Vector PDF Invoice, emails Buyer + Merchant via Resend
 *                                (with 1-click WhatsApp dispatch buttons if buyer gave WhatsApp),
 *                                plus dormant Meta WhatsApp Cloud API hook
 * - GET  /api/payfast/invoice  : Streams verified PDF Invoice directly to browser on success screen
 * - GET  /api/payfast/config   : Returns public sandbox/live mode & shipping rates
 *
 * Cloudflare Secrets (Dashboard -> Workers -> Settings -> Variables & Secrets):
 *   PAYFAST_MODE              = "sandbox" | "live"
 *   PAYFAST_MERCHANT_ID       = Live Payfast Merchant ID
 *   PAYFAST_MERCHANT_KEY      = Live Payfast Merchant Key
 *   PAYFAST_PASSPHRASE        = Live Payfast Security Passphrase
 *   RESEND_API_KEY            = Resend API Key (re_...) for branded PDF invoice emails
 *   WHATSAPP_ACCESS_TOKEN     = (Optional later) Meta WhatsApp Cloud API permanent token
 *   WHATSAPP_PHONE_NUMBER_ID  = (Optional later) Meta WhatsApp Phone Number ID
 */

import { generateInvoicePdf } from "./invoice-pdf.js";

const COMPANY_CIPC_REG = "2026/983654/07";

const CATALOG = {
  home_kit: {
    name: "Home / Educator Kit (1 Learner)",
    sub: "32 wipe-clean gloss pages (16 cards), 8 dry-erase markers, sponge & CAPS guide",
    price: 249,
  },
  classroom_pack: {
    name: "10-Learner Classroom Pack",
    sub: "10 complete Savanna Ochre kits, 80 markers, storage tub & Printed Teacher Guide",
    price: 2190,
  },
  grade_bundle: {
    name: "Grade Bundle (30 Learners)",
    sub: "3 x 10-Learner Classroom Packs, 24 spare markers & 3 Printed Teacher Guides",
    price: 6150,
  },
};

const SHIPPING = {
  pudo: {
    label: "Pudo Locker-to-Locker",
    fee: 60,
  },
  fastway: {
    label: "Fastway Couriers Door-to-Door",
    fee: 99,
  },
  freeThreshold: 1000,
};

const ALLOWED_PAYMENT_METHODS = new Set([
  "", "ef", "cc", "dc", "cp", "ss", "zp", "ap", "sp", "gp", "pf", "mc",
]);

const SANDBOX_DEFAULTS = {
  merchantId: "10004002",
  merchantKey: "q1cd2rdny4a53",
  passphrase: "payfast",
};

const DEFAULT_WEB3FORMS_KEY = "56b9c1de-46ec-437d-9ea3-ab7be4b21724";

// ---------------------------------------------------------------------------
// Pure-JS RFC 1321 MD5 (for Payfast signatures)
// ---------------------------------------------------------------------------
function md5(input) {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(offset + j * 4, true);

    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const sum = (A + F + K[i] + M[g]) >>> 0;
      const rot = (sum << S[i]) | (sum >>> (32 - S[i]));
      A = D; D = C; C = B; B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, a0, true); ov.setUint32(4, b0, true);
  ov.setUint32(8, c0, true); ov.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

function pfEncode(val) {
  return encodeURIComponent(String(val).trim())
    .replace(/%20/g, "+")
    .replace(/[!'()*~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function buildPayfastSignature(orderedPairs, passphrase) {
  const parts = [];
  for (const [key, val] of orderedPairs) {
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      parts.push(`${key}=${pfEncode(val)}`);
    }
  }
  if (passphrase && String(passphrase).trim() !== "") {
    parts.push(`passphrase=${pfEncode(passphrase)}`);
  }
  return md5(parts.join("&"));
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Cryptographic 6-character collision-proof reference suffix (unambiguous chars)
function generateOrderReference() {
  const ymd = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const randBytes = new Uint8Array(6);
  crypto.getRandomValues(randBytes);
  let code = "";
  for (let i = 0; i < 6; i++) code += alphabet[randBytes[i] % alphabet.length];
  return `MBM-${ymd}-${code}`;
}

// HMAC-SHA256 stateless token for instant on-screen PDF invoice downloads
function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64u) {
  const pad = b64u.length % 4 ? "=".repeat(4 - (b64u.length % 4)) : "";
  const bin = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmacSignHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret || "mbm-fallback-hmac"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function getPayfastCredentials(env) {
  const isLive = String(env.PAYFAST_MODE || "sandbox").toLowerCase() === "live";
  if (isLive) {
    const merchantId = (env.PAYFAST_MERCHANT_ID || "").trim();
    const merchantKey = (env.PAYFAST_MERCHANT_KEY || "").trim();
    const passphrase = (env.PAYFAST_PASSPHRASE || "").trim();
    if (!merchantId || !merchantKey) {
      return {
        error: "Payfast Live mode is enabled, but PAYFAST_MERCHANT_ID or PAYFAST_MERCHANT_KEY is missing in Cloudflare Secrets.",
      };
    }
    return {
      mode: "live",
      merchantId,
      merchantKey,
      passphrase,
      processUrl: "https://www.payfast.co.za/eng/process",
      validateUrl: "https://www.payfast.co.za/eng/query/validate",
    };
  }
  return {
    mode: "sandbox",
    merchantId: (env.PAYFAST_SANDBOX_MERCHANT_ID || SANDBOX_DEFAULTS.merchantId).trim(),
    merchantKey: (env.PAYFAST_SANDBOX_MERCHANT_KEY || SANDBOX_DEFAULTS.merchantKey).trim(),
    passphrase:
      env.PAYFAST_SANDBOX_PASSPHRASE !== undefined
        ? String(env.PAYFAST_SANDBOX_PASSPHRASE).trim()
        : SANDBOX_DEFAULTS.passphrase,
    processUrl: "https://sandbox.payfast.co.za/eng/process",
    validateUrl: "https://sandbox.payfast.co.za/eng/query/validate",
  };
}

function cleanText(val, maxLen) {
  return String(val || "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, maxLen);
}

function normalizeZaCell(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("27") && digits.length === 11) return "0" + digits.slice(2);
  return digits.slice(0, 15);
}

// Convert South African number (0821234567 or 27821234567) -> E.164 digits without + (27821234567)
function toWhatsAppIntl(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 10) return "27" + digits.slice(1);
  if (digits.startsWith("27") && digits.length === 11) return digits;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return "";
}

function formatDateSA(date = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-ZA", {
      day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Johannesburg",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function parseSkuCompact(skuStr) {
  const items = [];
  let subtotal = 0;
  for (const part of String(skuStr || "").split(",")) {
    const [sku, qStr] = part.trim().split(":");
    const item = CATALOG[sku];
    const qty = parseInt(qStr, 10);
    if (item && qty > 0) {
      subtotal += item.price * qty;
      items.push({ name: item.name, sub: item.sub, qty, unitPrice: item.price });
    }
  }
  return { items, subtotal };
}

// ---------------------------------------------------------------------------
// POST /api/payfast/checkout
// ---------------------------------------------------------------------------
async function handleCheckout(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }

  const creds = getPayfastCredentials(env);
  if (creds.error) return jsonResponse({ error: creds.error }, 500);

  // 1. Validate cart & compute server-authoritative ZAR totals
  const rawCart = body.cart || {};
  const lineItems = [];
  const compactSkus = [];
  const invoiceItems = [];
  let subtotal = 0;
  let totalUnits = 0;

  for (const [sku, rawQty] of Object.entries(rawCart)) {
    const item = CATALOG[sku];
    const qty = parseInt(rawQty, 10);
    if (!item || !Number.isFinite(qty) || qty <= 0 || qty > 500) continue;
    subtotal += item.price * qty;
    totalUnits += qty;
    lineItems.push(`${qty}x ${item.name}`);
    compactSkus.push(`${sku}:${qty}`);
    invoiceItems.push({ name: item.name, sub: item.sub, qty, unitPrice: item.price });
  }

  if (subtotal <= 0 || lineItems.length === 0) {
    return jsonResponse({ error: "Your cart is empty. Please add at least one kit before paying." }, 400);
  }

  // 2. Validate buyer contact & double-entered email match
  const buyer = body.buyer || {};
  const firstName = cleanText(buyer.firstName, 60);
  const lastName = cleanText(buyer.lastName, 60);
  const email = cleanText(buyer.email, 100);
  const confirmEmail = cleanText(buyer.confirmEmail, 100);
  const cell = normalizeZaCell(buyer.cell);
  const whatsappRaw = cleanText(buyer.whatsapp, 25);
  const whatsappIntl = toWhatsAppIntl(whatsappRaw);
  const company = cleanText(buyer.company, 80);

  if (!firstName || !lastName) {
    return jsonResponse({ error: "Please enter both your first name and last name." }, 400);
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: "Please enter a valid email address for your PDF invoice and tracking." }, 400);
  }
  if (confirmEmail && email.toLowerCase() !== confirmEmail.toLowerCase()) {
    return jsonResponse({ error: "Your two email addresses do not match. Please double-check to ensure you receive your invoice." }, 400);
  }
  if (cell.length < 9) {
    return jsonResponse({ error: "Please enter a valid South African cellphone number for courier SMS notifications." }, 400);
  }

  // 3. Validate Pudo vs Fastway delivery details
  const delivery = body.delivery || {};
  const deliveryMethod = delivery.method === "fastway" ? "fastway" : "pudo";
  const shippingCfg = SHIPPING[deliveryMethod];
  const freeShipping = subtotal >= SHIPPING.freeThreshold;
  const shippingFee = freeShipping ? 0 : shippingCfg.fee;
  const total = subtotal + shippingFee;

  const province = cleanText(delivery.province, 40);
  const city = cleanText(delivery.city, 60);
  const suburb = cleanText(delivery.suburb, 60);
  const postalCode = cleanText(delivery.postalCode, 12);
  const street = cleanText(delivery.street, 100);
  const lockerName = cleanText(delivery.lockerName, 100);
  const instructions = cleanText(delivery.instructions, 120);

  if (!province || !city || !postalCode) {
    return jsonResponse({ error: "Please complete your city, province, and postal code." }, 400);
  }
  if (deliveryMethod === "pudo" && !lockerName) {
    return jsonResponse({ error: "Please enter your preferred Pudo Locker name or shopping centre." }, 400);
  }
  if (deliveryMethod === "fastway" && (!street || !suburb)) {
    return jsonResponse({ error: "Please enter your street address and suburb for Fastway door-to-door delivery." }, 400);
  }

  // 4. Optional pre-selected payment method
  const paymentMethod = String(body.paymentMethod || "").trim().toLowerCase();
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return jsonResponse({ error: "Unsupported payment method selected." }, 400);
  }

  // 5. Cryptographic unique reference & Payfast parameters
  const reference = generateOrderReference();
  const origin = new URL(request.url).origin;
  const returnUrl = `${origin}/?payment=success&ref=${encodeURIComponent(reference)}`;
  const cancelUrl = `${origin}/?payment=cancelled&ref=${encodeURIComponent(reference)}`;
  const notifyUrl = `${origin}/api/payfast/itn`;

  const deliverySummary =
    deliveryMethod === "pudo"
      ? `PUDO LOCKER: ${lockerName}${suburb ? ", " + suburb : ""}, ${city}, ${province}, ${postalCode}`
      : `FASTWAY DOOR: ${street}, ${suburb}, ${city}, ${province}, ${postalCode}`;

  const shippingSummary = freeShipping
    ? `${shippingCfg.label} (FREE - Order R1,000+)`
    : `${shippingCfg.label} (R${shippingFee})`;

  const itemName = cleanText(
    totalUnits === 1 ? `Savanna Ochre - ${lineItems[0]}` : `Mzansi Bright Minds Order ${reference}`,
    100
  );
  const itemDescription = cleanText(`${lineItems.join(" | ")} | ${shippingSummary}`, 255);
  const ordersEmail = (env.ORDERS_EMAIL || "orders@mzansibrightminds.co.za").trim();

  // Pack structured metadata cleanly into Payfast custom_str1..5 (255 chars max each)
  const customStr4 = cleanText(
    `CELL=${cell}|WA=${whatsappIntl || "NONE"}${instructions ? "|NOTE=" + instructions : ""}`,
    255
  );

  const orderedPairs = [
    ["merchant_id", creds.merchantId],
    ["merchant_key", creds.merchantKey],
    ["return_url", returnUrl],
    ["cancel_url", cancelUrl],
    ["notify_url", notifyUrl],
    ["name_first", firstName],
    ["name_last", lastName],
    ["email_address", email],
    ["cell_number", cell],
    ["m_payment_id", reference],
    ["amount", total.toFixed(2)],
    ["item_name", itemName],
    ["item_description", itemDescription],
    ["custom_str1", cleanText(`${deliveryMethod}|${shippingFee}|${shippingCfg.label}`, 255)],
    ["custom_str2", cleanText(deliverySummary, 255)],
    ["custom_str3", cleanText(compactSkus.join(","), 255)],
    ["custom_str4", customStr4],
    ["custom_str5", cleanText(company || "Home / Direct Buyer", 255)],
    ["email_confirmation", "1"],
    ["confirmation_address", ordersEmail],
  ];

  if (paymentMethod) orderedPairs.push(["payment_method", paymentMethod]);

  const signature = buildPayfastSignature(orderedPairs, creds.passphrase);
  const fields = [...orderedPairs, ["signature", signature]].map(([name, value]) => ({ name, value }));

  // Build tamper-proof signed PDF invoice link for the confirmation screen (bounce fallback!)
  const invoicePayload = {
    reference,
    dateStr: formatDateSA(),
    buyerName: `${firstName} ${lastName}`,
    buyerEmail: email,
    buyerCell: cell,
    buyerOrg: company || "Home / Direct Buyer",
    courierLabel: shippingCfg.label,
    deliveryAddress: deliverySummary,
    deliveryNotes: instructions,
    items: invoiceItems,
    subtotalZar: subtotal,
    shippingZar: shippingFee,
    totalZar: total,
    companyReg: env.COMPANY_CIPC_REG || COMPANY_CIPC_REG,
  };
  const encodedPayload = toBase64Url(JSON.stringify(invoicePayload));
  const invoiceSig = await hmacSignHex(creds.passphrase || creds.merchantKey, encodedPayload);
  const invoiceDownloadUrl = `/api/payfast/invoice?d=${encodeURIComponent(encodedPayload)}&s=${invoiceSig}`;

  return jsonResponse({
    processUrl: creds.processUrl,
    fields,
    reference,
    mode: creds.mode,
    subtotalZar: subtotal,
    shippingZar: shippingFee,
    totalZar: total,
    deliveryLabel: shippingSummary,
    deliveryAddress: deliverySummary,
    invoiceDownloadUrl,
  });
}

// ---------------------------------------------------------------------------
// GET /api/payfast/invoice?d=<b64url>&s=<hmac> (Instant Verified PDF Download)
// ---------------------------------------------------------------------------
async function handleInvoiceDownload(request, env) {
  const url = new URL(request.url);
  const d = url.searchParams.get("d") || "";
  const s = url.searchParams.get("s") || "";
  if (!d || !s) return new Response("Missing invoice token", { status: 400 });

  const creds = getPayfastCredentials(env);
  const expected = await hmacSignHex(creds.passphrase || creds.merchantKey, d);
  if (!timingSafeEqual(expected, s)) {
    return new Response("Invalid invoice signature", { status: 403 });
  }

  let order;
  try {
    order = JSON.parse(fromBase64Url(d));
  } catch {
    return new Response("Malformed invoice payload", { status: 400 });
  }

  const pdf = generateInvoicePdf(order);
  return new Response(pdf.bytes, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${pdf.filename}"`,
      "cache-control": "private, max-age=3600",
    },
  });
}

// ---------------------------------------------------------------------------
// Resend Email Helpers (Branded Buyer Invoice + Merchant Dispatch Email)
// ---------------------------------------------------------------------------
async function sendResendEmail(apiKey, payload, label) {
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const text = await resp.text();
  if (!resp.ok) {
    console.error(`[RESEND ERROR] ${label} HTTP ${resp.status}: ${text}`);
  } else {
    console.log(`[RESEND OK] ${label} HTTP ${resp.status}: ${text}`);
  }
  return { ok: resp.ok, status: resp.status, text };
}

function buildBuyerEmailHtml(order) {
  const itemsHtml = order.items
    .map(
      (it) =>
        `<tr>
          <td style="padding:10px 12px;border-bottom:1px solid #EBDAC0;"><strong>${escapeHtml(it.name)}</strong><br/><span style="font-size:12px;color:#6F5D4B;">${escapeHtml(it.sub || "")}</span></td>
          <td style="padding:10px 12px;border-bottom:1px solid #EBDAC0;text-align:center;">${it.qty}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #EBDAC0;text-align:right;font-weight:700;">R ${(it.qty * it.unitPrice).toFixed(2)}</td>
        </tr>`
    )
    .join("");

  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#FAF3E6;font-family:Arial,Helvetica,sans-serif;color:#2B2118;">
    <div style="max-width:620px;margin:20px auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E5D4B7;">
      <div style="background:#2B2118;padding:24px 28px;text-align:center;border-bottom:5px solid #D98A2B;">
        <img src="https://www.mzansibrightminds.co.za/assets/brand/Mzansi_Bright_Minds_Circular_Badge_512x512.png" alt="Mzansi Bright Minds" width="76" height="76" style="display:block;margin:0 auto 10px;" />
        <h1 style="margin:0;color:#FFFFFF;font-size:22px;">Enkosi, ${escapeHtml(order.buyerFirstName)}! Your Order Is Confirmed</h1>
        <p style="margin:6px 0 0;color:#F4C430;font-size:13px;font-weight:700;">Order Reference: ${escapeHtml(order.reference)} · PAID IN FULL</p>
      </div>
      <div style="padding:24px 28px;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 14px;">Thank you for supporting <strong>Mzansi Bright Minds (Pty) Ltd</strong>! Your Payfast payment has been verified and your official <strong>PDF Invoice</strong> is attached to this email.</p>
        <div style="background:#FAF3E6;border:1px solid #DFCBB0;border-radius:12px;padding:14px 16px;margin-bottom:18px;">
          <div style="font-size:11px;font-weight:800;color:#B56B15;text-transform:uppercase;letter-spacing:0.06em;">Courier Dispatch Details</div>
          <div style="margin-top:4px;font-weight:700;">${escapeHtml(order.courierLabel)}</div>
          <div style="font-size:13px;color:#4A3828;">${escapeHtml(order.deliveryAddress)}</div>
          ${order.deliveryNotes ? `<div style="font-size:12px;color:#7A6856;margin-top:4px;">Note: ${escapeHtml(order.deliveryNotes)}</div>` : ""}
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
          <tr style="background:#2B2118;color:#FAF3E6;">
            <th style="padding:9px 12px;text-align:left;">Item</th>
            <th style="padding:9px 12px;text-align:center;">Qty</th>
            <th style="padding:9px 12px;text-align:right;">Total</th>
          </tr>
          ${itemsHtml}
          <tr style="background:#FFF8EA;">
            <td colspan="2" style="padding:9px 12px;font-weight:700;">Courier (${escapeHtml(order.courierLabel)})</td>
            <td style="padding:9px 12px;text-align:right;font-weight:700;">${order.shippingZar === 0 ? "FREE" : "R " + order.shippingZar.toFixed(2)}</td>
          </tr>
          <tr style="background:#2B2118;color:#FFFFFF;">
            <td colspan="2" style="padding:11px 12px;font-weight:800;color:#F4C430;">TOTAL PAID (ZAR)</td>
            <td style="padding:11px 12px;text-align:right;font-weight:800;font-size:16px;">R ${order.totalZar.toFixed(2)}</td>
          </tr>
        </table>
        <div style="background:#F2FAF4;border:1px solid #3E9C4F;border-radius:12px;padding:14px 16px;margin-bottom:18px;text-align:center;">
          <strong style="color:#217332;display:block;margin-bottom:6px;">🎁 Your Free Grade R–3 CAPS Guide &amp; Answer Key</strong>
          <a href="https://www.mzansibrightminds.co.za/iq-guide/" style="display:inline-block;background:#3E9C4F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:10px 20px;border-radius:999px;font-size:13px;">Open Free CAPS Guide →</a>
        </div>
        <p style="font-size:12.5px;color:#6F5D4B;margin:0;">We dispatch within 1–2 business days from Boksburg, Ekurhuleni. Simply reply to this email (<strong>orders@mzansibrightminds.co.za</strong>) if you have any questions!</p>
      </div>
      <div style="background:#FAF3E6;padding:14px 24px;text-align:center;font-size:11.5px;color:#7A6856;border-top:1px solid #E5D4B7;">
        <strong>Sawubona · Dumela · Molweni · Thobela · Hallo</strong><br/>
        Mzansi Bright Minds (Pty) Ltd · CIPC Reg: ${escapeHtml(order.companyReg)} · Boksburg, Gauteng
      </div>
    </div>
  </body></html>`;
}

function buildMerchantDispatchHtml(order, mode, pfMeta) {
  const waConfirmText = encodeURIComponent(
    `Sawubona ${order.buyerFirstName}! 👋 Thank you for your Mzansi Bright Minds order (${order.reference}) — R${order.totalZar.toFixed(2)} confirmed via Payfast! We are packing your Savanna Ochre kit for ${order.courierLabel} (${order.deliveryAddress}). Your PDF invoice was emailed to ${order.buyerEmail}. Free CAPS Guide: https://www.mzansibrightminds.co.za/iq-guide 🦁✨`
  );
  const waTrackingText = encodeURIComponent(
    `Sawubona ${order.buyerFirstName}! 🚚 Great news — your Mzansi Bright Minds order (${order.reference}) has been dispatched via ${order.courierLabel}! Your tracking / Pudo PIN is: [PASTE TRACKING HERE]. Enjoy your Savanna Ochre Mzansi IQ kit! 🦁`
  );

  // ONLY render WhatsApp action buttons when the buyer actually supplied a WhatsApp number!
  const waSection = order.buyerWhatsAppIntl
    ? `<div style="background:#E8F8EC;border:1.5px solid #25D366;border-radius:12px;padding:14px 16px;margin:16px 0;">
         <strong style="color:#128C7E;display:block;margin-bottom:8px;">📲 Buyer Opted In for WhatsApp Updates (+${escapeHtml(order.buyerWhatsAppIntl)}):</strong>
         <a href="https://wa.me/${escapeHtml(order.buyerWhatsAppIntl)}?text=${waConfirmText}" style="display:inline-block;background:#25D366;color:#FFFFFF;text-decoration:none;font-weight:700;padding:9px 16px;border-radius:8px;font-size:13px;margin-right:8px;margin-bottom:6px;">📲 Send Confirmation on WhatsApp</a>
         <a href="https://wa.me/${escapeHtml(order.buyerWhatsAppIntl)}?text=${waTrackingText}" style="display:inline-block;background:#128C7E;color:#FFFFFF;text-decoration:none;font-weight:700;padding:9px 16px;border-radius:8px;font-size:13px;margin-bottom:6px;">🚚 Send Tracking on WhatsApp</a>
         <div style="font-size:11.5px;color:#4A3828;margin-top:4px;">Tip: Attach the PDF invoice from this email right inside WhatsApp if needed!</div>
       </div>`
    : `<div style="background:#FAF6EE;border:1px solid #DFCBB0;border-radius:10px;padding:10px 14px;margin:14px 0;font-size:12.5px;color:#6F5D4B;">
         <strong>WhatsApp Status:</strong> Buyer did not provide a WhatsApp number — <strong>email-only notifications</strong>.
       </div>`;

  const itemsList = order.items
    .map((it) => `<li><strong>${it.qty}×</strong> ${escapeHtml(it.name)} (R ${(it.qty * it.unitPrice).toFixed(2)})</li>`)
    .join("");

  return `<!DOCTYPE html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#2B2118;font-size:14px;line-height:1.55;">
    <div style="max-width:640px;margin:0 auto;border-top:5px solid #3E9C4F;padding-top:14px;">
      <h2 style="margin:0 0 6px;color:#217332;">${mode === "sandbox" ? "[SANDBOX TEST] " : ""}PAID ORDER READY FOR DISPATCH</h2>
      <p style="margin:0 0 14px;color:#5C4B37;">Order <strong>${escapeHtml(order.reference)}</strong> · Payfast ID <strong>#${escapeHtml(pfMeta.pfPaymentId)}</strong> · Gross <strong>R ${escapeHtml(pfMeta.gross)}</strong> (Fee R ${escapeHtml(pfMeta.fee)} · Net <strong>R ${escapeHtml(pfMeta.net)}</strong>)</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:14px;">
        <tr style="background:#FAF3E6;"><td style="padding:8px;border:1px solid #DFCBB0;font-weight:700;width:32%;">Buyer</td><td style="padding:8px;border:1px solid #DFCBB0;">${escapeHtml(order.buyerName)} (${escapeHtml(order.buyerOrg)})</td></tr>
        <tr><td style="padding:8px;border:1px solid #DFCBB0;font-weight:700;">Email (Invoice Sent)</td><td style="padding:8px;border:1px solid #DFCBB0;">${escapeHtml(order.buyerEmail)}</td></tr>
        <tr style="background:#FAF3E6;"><td style="padding:8px;border:1px solid #DFCBB0;font-weight:700;">Courier Cellphone</td><td style="padding:8px;border:1px solid #DFCBB0;">${escapeHtml(order.buyerCell)}</td></tr>
        <tr><td style="padding:8px;border:1px solid #DFCBB0;font-weight:700;">Courier Service</td><td style="padding:8px;border:1px solid #DFCBB0;"><strong>${escapeHtml(order.courierLabel)}</strong> (${order.shippingZar === 0 ? "FREE" : "R " + order.shippingZar.toFixed(2)})</td></tr>
        <tr style="background:#FFF8EA;"><td style="padding:8px;border:1px solid #D98A2B;font-weight:700;">Delivery Destination</td><td style="padding:8px;border:1px solid #D98A2B;"><strong>${escapeHtml(order.deliveryAddress)}</strong>${order.deliveryNotes ? "<br/>Note: " + escapeHtml(order.deliveryNotes) : ""}</td></tr>
      </table>
      <p style="margin:0 0 6px;font-weight:700;">Items to Pack:</p>
      <ul style="margin:0 0 14px;padding-left:20px;">${itemsList}</ul>
      ${waSection}
      <p style="font-size:12px;color:#7A6856;">The buyer's official PDF Invoice (<strong>${escapeHtml(order.reference)}</strong>) is attached for your accounting file.</p>
    </div>
  </body></html>`;
}

// Optional dormant Meta WhatsApp Cloud API hook (activates automatically when secrets are added)
async function sendWhatsAppCloudIfConfigured(env, order) {
  if (!order.buyerWhatsAppIntl || !env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    return;
  }
  const templateName = (env.WHATSAPP_ORDER_TEMPLATE || "order_confirmation").trim();
  try {
    await fetch(
      `https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: order.buyerWhatsAppIntl,
          type: "template",
          template: {
            name: templateName,
            language: { code: "en" },
            components: [
              {
                type: "body",
                parameters: [
                  { type: "text", text: order.buyerFirstName },
                  { type: "text", text: order.reference },
                  { type: "text", text: `R${order.totalZar.toFixed(2)}` },
                  { type: "text", text: order.courierLabel },
                ],
              },
            ],
          },
        }),
      }
    );
  } catch {
    // Non-blocking
  }
}

// ---------------------------------------------------------------------------
// POST /api/payfast/itn
// ---------------------------------------------------------------------------
async function handleItn(request, env) {
  const rawBody = await request.text();
  if (!rawBody) {
    console.error("[ITN] Empty ITN body");
    return new Response("Empty ITN body", { status: 400 });
  }

  const creds = getPayfastCredentials(env);
  if (creds.error) {
    console.error("[ITN] Creds error:", creds.error);
    return new Response(creds.error, { status: 500 });
  }

  // Per Payfast ITN docs: ALL posted fields (INCLUDING empty ones like custom_int1=)
  // except "signature" MUST be included in exact posted order for ITN verification.
  const data = {};
  const paramParts = [];
  const rawParamParts = [];
  let receivedSignature = "";

  for (const segment of rawBody.split("&")) {
    if (!segment) continue;
    const eq = segment.indexOf("=");
    if (eq === -1) continue;
    const key = segment.slice(0, eq);
    const rawVal = segment.slice(eq + 1);
    const decodedVal = decodeURIComponent(rawVal.replace(/\+/g, " "));
    data[key] = decodedVal;
    if (key === "signature") {
      receivedSignature = decodedVal.toLowerCase();
    } else {
      paramParts.push(`${key}=${pfEncode(decodedVal)}`);
      rawParamParts.push(`${key}=${rawVal}`);
    }
  }

  console.log("[ITN] Received", {
    mode: creds.mode,
    ref: data.m_payment_id,
    pfId: data.pf_payment_id,
    status: data.payment_status,
    gross: data.amount_gross,
    merchant: data.merchant_id,
  });

  if (String(data.merchant_id || "").trim() !== creds.merchantId) {
    console.error("[ITN] Merchant ID mismatch:", data.merchant_id, "!==", creds.merchantId);
    return new Response("Merchant ID mismatch", { status: 400 });
  }

  const pfParamString = paramParts.join("&");
  const rawParamString = rawParamParts.join("&");
  const passSuffix = creds.passphrase ? `&passphrase=${pfEncode(creds.passphrase)}` : "";
  const expectedSignature = md5(`${pfParamString}${passSuffix}`);
  const expectedRawSignature = md5(`${rawParamString}${passSuffix}`);
  // Also compute non-empty variant as safety check in case Payfast omits blanks on a specific flow
  const nonEmptyParamString = paramParts.filter((p) => !p.endsWith("=")).join("&");
  const expectedNonEmpty = md5(`${nonEmptyParamString}${passSuffix}`);

  const sigValid =
    Boolean(receivedSignature) &&
    (timingSafeEqual(expectedSignature, receivedSignature) ||
      timingSafeEqual(expectedRawSignature, receivedSignature) ||
      timingSafeEqual(expectedNonEmpty, receivedSignature));

  if (!sigValid) {
    console.error("[ITN] Invalid signature", {
      receivedSignature,
      expectedSignature,
      expectedRawSignature,
      expectedNonEmpty,
    });
    return new Response("Invalid signature", { status: 400 });
  }

  // Server-to-server validation back to Payfast using pfParamString (without signature/passphrase)
  let pfValid = false;
  let valText = "";
  try {
    const valResp = await fetch(creds.validateUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "MzansiBrightMinds-CloudflareWorker/1.0",
      },
      body: pfParamString,
    });
    valText = (await valResp.text()).trim();
    pfValid = valResp.ok && valText === "VALID";
    console.log("[ITN] Payfast server validate:", valResp.status, valText);
  } catch (err) {
    console.error("[ITN] Payfast validate fetch error:", String(err));
    pfValid = false;
  }

  if (!pfValid) {
    console.error("[ITN] Payfast validation failed:", valText);
    return new Response("Payfast validation failed", { status: 400 });
  }

  if (String(data.payment_status || "").toUpperCase() === "COMPLETE") {
    const [cMethod, cFeeStr, cLabel] = String(data.custom_str1 || "").split("|");
    const shippingZar = Number.isFinite(Number(cFeeStr)) ? Number(cFeeStr) : 0;
    const courierLabel = cLabel || (cMethod === "fastway" ? "Fastway Couriers Door-to-Door" : "Pudo Locker-to-Locker");

    const parsedSkus = parseSkuCompact(data.custom_str3);
    const grossZar = Number(data.amount_gross || 0);
    const subtotalZar = parsedSkus.items.length ? parsedSkus.subtotal : Math.max(0, grossZar - shippingZar);

    let buyerCell = "";
    let buyerWhatsAppIntl = "";
    let deliveryNotes = "";
    for (const seg of String(data.custom_str4 || "").split("|")) {
      if (seg.startsWith("CELL=")) buyerCell = seg.slice(5);
      else if (seg.startsWith("WA=")) {
        const w = seg.slice(3);
        if (w && w !== "NONE") buyerWhatsAppIntl = w;
      } else if (seg.startsWith("NOTE=")) deliveryNotes = seg.slice(5);
    }

    const order = {
      reference: data.m_payment_id || generateOrderReference(),
      dateStr: formatDateSA(),
      payfastPaymentId: data.pf_payment_id || "",
      buyerFirstName: data.name_first || "Customer",
      buyerName: `${data.name_first || ""} ${data.name_last || ""}`.trim() || "Valued Customer",
      buyerEmail: (data.email_address || "").trim(),
      buyerCell: buyerCell || "-",
      buyerWhatsAppIntl,
      buyerOrg: data.custom_str5 || "Home / Direct Buyer",
      paymentLabel: "Payfast (Verified)",
      courierLabel,
      deliveryAddress: data.custom_str2 || "-",
      deliveryNotes,
      items: parsedSkus.items,
      fallbackItem: data.item_name || "Savanna Ochre - Mzansi IQ Kit",
      subtotalZar,
      shippingZar,
      totalZar: grossZar || subtotalZar + shippingZar,
      companyReg: env.COMPANY_CIPC_REG || COMPANY_CIPC_REG,
    };

    const pdf = generateInvoicePdf(order);
    const ordersEmail = (env.ORDERS_EMAIL || "orders@mzansibrightminds.co.za").trim();
    const resendKey = (env.RESEND_API_KEY || "").trim();
    const modeTag = creds.mode === "sandbox" ? "[SANDBOX TEST] " : "";

    let merchantNotified = false;

    if (resendKey) {
      const fromAddress = (env.RESEND_FROM || `Mzansi Bright Minds <${ordersEmail}>`).trim();
      const attachment = [{ filename: pdf.filename, content: pdf.base64 }];

      if (order.buyerEmail) {
        try {
          await sendResendEmail(
            resendKey,
            {
              from: fromAddress,
              to: [order.buyerEmail],
              reply_to: ordersEmail,
              subject: `${modeTag}Order Confirmed & Invoice (${order.reference}) — Mzansi Bright Minds`,
              html: buildBuyerEmailHtml(order),
              attachments: attachment,
            },
            "buyer"
          );
        } catch (err) {
          console.error("[RESEND] Buyer exception:", String(err));
        }
      }

      try {
        const mRes = await sendResendEmail(
          resendKey,
          {
            from: fromAddress,
            to: [ordersEmail],
            reply_to: order.buyerEmail || ordersEmail,
            subject: `${modeTag}[PAID ORDER — DISPATCH] ${order.reference} — R${order.totalZar.toFixed(2)} (${order.buyerName})`,
            html: buildMerchantDispatchHtml(order, creds.mode, {
              pfPaymentId: data.pf_payment_id || "",
              gross: data.amount_gross || order.totalZar.toFixed(2),
              fee: data.amount_fee || "0.00",
              net: data.amount_net || order.totalZar.toFixed(2),
            }),
            attachments: attachment,
          },
          "merchant"
        );
        merchantNotified = mRes.ok;
      } catch (err) {
        console.error("[RESEND] Merchant exception:", String(err));
      }
    }

    // Automatic Web3Forms safety fallback if Resend is not set OR if Resend returned an error (e.g. DNS still verifying)
    if (!merchantNotified) {
      const web3Key = (env.WEB3FORMS_ACCESS_KEY || DEFAULT_WEB3FORMS_KEY).trim();
      const fd = new FormData();
      fd.append("access_key", web3Key);
      fd.append("from_name", "Mzansi Bright Minds Payfast Checkout");
      fd.append("subject", `${modeTag}[PAID ORDER — DISPATCH] ${order.reference} — R${order.totalZar.toFixed(2)}`);
      if (order.buyerEmail) fd.append("replyto", order.buyerEmail);
      fd.append("order_reference", order.reference);
      fd.append("payfast_payment_id", order.payfastPaymentId);
      fd.append("amount_paid_zar", `R${order.totalZar.toFixed(2)}`);
      fd.append("buyer_name", order.buyerName);
      fd.append("buyer_email", order.buyerEmail);
      fd.append("courier_cell", order.buyerCell);
      fd.append("whatsapp_updates", order.buyerWhatsAppIntl ? `+${order.buyerWhatsAppIntl}` : "None (Email Only)");
      fd.append("courier", order.courierLabel);
      fd.append("delivery_address", order.deliveryAddress);
      fd.append("items", data.item_description || data.custom_str3 || "");
      try {
        const wRes = await fetch("https://api.web3forms.com/submit", { method: "POST", headers: { Accept: "application/json" }, body: fd });
        console.log("[WEB3FORMS FALLBACK]", wRes.status);
      } catch (err) {
        console.error("[WEB3FORMS FALLBACK ERR]", String(err));
      }
    }

    await sendWhatsAppCloudIfConfigured(env, order);
  }

  return new Response("OK", { status: 200 });
}

// ---------------------------------------------------------------------------
// Worker Fetch Entrypoint
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/payfast/config" && request.method === "GET") {
      const mode = String(env.PAYFAST_MODE || "sandbox").toLowerCase() === "live" ? "live" : "sandbox";
      return jsonResponse({
        mode,
        cipcReg: env.COMPANY_CIPC_REG || COMPANY_CIPC_REG,
        resendConfigured: Boolean((env.RESEND_API_KEY || "").trim()),
        shipping: {
          pudo: SHIPPING.pudo.fee,
          fastway: SHIPPING.fastway.fee,
          freeThreshold: SHIPPING.freeThreshold,
        },
      });
    }

    if (url.pathname === "/api/payfast/checkout" && request.method === "POST") {
      return handleCheckout(request, env);
    }

    if (url.pathname === "/api/payfast/invoice" && request.method === "GET") {
      return handleInvoiceDownload(request, env);
    }

    if (url.pathname === "/api/payfast/itn" && request.method === "POST") {
      return handleItn(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};
