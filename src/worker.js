/**
 * Mzansi Bright Minds (Pty) Ltd — Cloudflare Worker
 * Handles secure server-side Payfast checkout signing (/api/payfast/checkout),
 * Instant Transaction Notification verification (/api/payfast/itn),
 * and public gateway config (/api/payfast/config), while serving static site
 * assets via env.ASSETS.
 *
 * Cloudflare Secrets (set in Dashboard -> Workers -> Settings -> Variables & Secrets):
 *   PAYFAST_MODE         = "sandbox" | "live"  (default: "sandbox")
 *   PAYFAST_MERCHANT_ID  = your live Payfast Merchant ID
 *   PAYFAST_MERCHANT_KEY = your live Payfast Merchant Key
 *   PAYFAST_PASSPHRASE   = your live Payfast Security Passphrase
 *   WEB3FORMS_ACCESS_KEY = optional override for paid-order dispatch emails
 */

const CATALOG = {
  home_kit: {
    name: "Home / Educator Kit (1 Learner)",
    price: 249,
  },
  classroom_pack: {
    name: "10-Learner Classroom Pack",
    price: 2190,
  },
  grade_bundle: {
    name: "Grade Bundle (30 Learners)",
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

// Official Payfast payment_method codes (empty string = show all methods on Payfast)
const ALLOWED_PAYMENT_METHODS = new Set([
  "",
  "ef", // Instant EFT
  "cc", // Credit Card
  "dc", // Debit Card
  "cp", // Capitec Pay
  "ss", // SnapScan
  "zp", // Zapper
  "ap", // Apple Pay
  "sp", // Samsung Pay
  "gp", // Google Pay
  "pf", // Payflex BNPL
  "mc", // Mobicred
]);

// Official public Payfast sandbox credentials (ONLY used when PAYFAST_MODE !== "live")
const SANDBOX_DEFAULTS = {
  merchantId: "10000100",
  merchantKey: "46f0cd694581a",
  passphrase: "jt7NOE43FZPn",
};

const DEFAULT_WEB3FORMS_KEY = "56b9c1de-46ec-437d-9ea3-ab7be4b21724";

// ---------------------------------------------------------------------------
// Pure-JS RFC 1321 MD5 (UTF-8 safe, zero dependencies, Cloudflare Workers compatible)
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
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const sum = (A + F + K[i] + M[g]) >>> 0;
      const rot = (sum << S[i]) | (sum >>> (32 - S[i]));
      A = D;
      D = C;
      C = B;
      B = (B + rot) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, a0, true);
  ov.setUint32(4, b0, true);
  ov.setUint32(8, c0, true);
  ov.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Exact PHP urlencode() parity required by Payfast signature verification:
 * - spaces become "+"
 * - uppercase %XX hex escapes
 * - ! ' ( ) * ~ are percent-encoded
 */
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
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getPayfastCredentials(env) {
  const isLive = String(env.PAYFAST_MODE || "sandbox").toLowerCase() === "live";
  if (isLive) {
    const merchantId = (env.PAYFAST_MERCHANT_ID || "").trim();
    const merchantKey = (env.PAYFAST_MERCHANT_KEY || "").trim();
    const passphrase = (env.PAYFAST_PASSPHRASE || "").trim();
    if (!merchantId || !merchantKey) {
      return {
        error:
          "Payfast Live mode is enabled, but PAYFAST_MERCHANT_ID or PAYFAST_MERCHANT_KEY is missing in Cloudflare Workers Secrets.",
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
    merchantId: (env.PAYFAST_MERCHANT_ID || SANDBOX_DEFAULTS.merchantId).trim(),
    merchantKey: (env.PAYFAST_MERCHANT_KEY || SANDBOX_DEFAULTS.merchantKey).trim(),
    passphrase:
      env.PAYFAST_PASSPHRASE !== undefined
        ? String(env.PAYFAST_PASSPHRASE).trim()
        : SANDBOX_DEFAULTS.passphrase,
    processUrl: "https://sandbox.payfast.co.za/eng/process",
    validateUrl: "https://sandbox.payfast.co.za/eng/query/validate",
  };
}

function cleanText(val, maxLen) {
  return String(val || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

function normalizeZaCell(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("27") && digits.length === 11) {
    return "0" + digits.slice(2);
  }
  return digits.slice(0, 15);
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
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
  if (creds.error) {
    return jsonResponse({ error: creds.error }, 500);
  }

  // 1. Validate cart items & compute authoritative server-side subtotal
  const rawCart = body.cart || {};
  const lineItems = [];
  let subtotal = 0;
  let totalUnits = 0;

  for (const [sku, rawQty] of Object.entries(rawCart)) {
    const item = CATALOG[sku];
    const qty = parseInt(rawQty, 10);
    if (!item || !Number.isFinite(qty) || qty <= 0 || qty > 500) continue;
    subtotal += item.price * qty;
    totalUnits += qty;
    lineItems.push(`${qty}x ${item.name}`);
  }

  if (subtotal <= 0 || lineItems.length === 0) {
    return jsonResponse({ error: "Your cart is empty. Please add at least one kit before paying." }, 400);
  }

  // 2. Validate buyer contact details
  const buyer = body.buyer || {};
  const firstName = cleanText(buyer.firstName, 60);
  const lastName = cleanText(buyer.lastName, 60);
  const email = cleanText(buyer.email, 100);
  const cell = normalizeZaCell(buyer.cell);
  const company = cleanText(buyer.company, 80);

  if (!firstName || !lastName) {
    return jsonResponse({ error: "Please enter both your first name and last name." }, 400);
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: "Please enter a valid email address for your receipt and tracking." }, 400);
  }
  if (cell.length < 9) {
    return jsonResponse({ error: "Please enter a valid South African cell / WhatsApp number for courier SMS notifications." }, 400);
  }

  // 3. Validate delivery method (Pudo Locker vs Fastway Door-to-Door)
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
    return jsonResponse({ error: "Please enter your preferred Pudo Locker name or mall." }, 400);
  }
  if (deliveryMethod === "fastway" && (!street || !suburb)) {
    return jsonResponse({ error: "Please enter your street address and suburb for Fastway door-to-door delivery." }, 400);
  }

  // 4. Validate optional pre-selected payment method
  const paymentMethod = String(body.paymentMethod || "").trim().toLowerCase();
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return jsonResponse({ error: "Unsupported payment method selected." }, 400);
  }

  // 5. Build unique order reference & Payfast custom_str fields (max 255 chars each)
  const now = new Date();
  const ymd = now.toISOString().slice(2, 10).replace(/-/g, "");
  const rand = Math.floor(1000 + Math.random() * 9000);
  const reference = `MBM-${ymd}-${rand}`;

  const origin = new URL(request.url).origin;
  const returnUrl = `${origin}/?payment=success&ref=${encodeURIComponent(reference)}`;
  const cancelUrl = `${origin}/?payment=cancelled&ref=${encodeURIComponent(reference)}`;
  const notifyUrl = `${origin}/api/payfast/itn`;

  const deliverySummary =
    deliveryMethod === "pudo"
      ? `PUDO LOCKER: ${lockerName}${suburb ? ", " + suburb : ""}, ${city}, ${province}, ${postalCode}`
      : `FASTWAY DOOR: ${street}, ${suburb}, ${city}, ${province}, ${postalCode}`;

  const shippingSummary = freeShipping
    ? `${shippingCfg.label} (FREE — Order R1,000+)`
    : `${shippingCfg.label} (R${shippingFee})`;

  const itemName = cleanText(
    totalUnits === 1 ? `Savanna Ochre — ${lineItems[0]}` : `Mzansi Bright Minds Order ${reference}`,
    100
  );
  const itemDescription = cleanText(`${lineItems.join(" | ")} | ${shippingSummary}`, 255);
  const ordersEmail = (env.ORDERS_EMAIL || "orders@mzansibrightminds.co.za").trim();

  // Exact Payfast Custom Integration parameter order (DO NOT re-order alphabetically!)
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
    ["custom_str1", cleanText(shippingSummary, 255)],
    ["custom_str2", cleanText(deliverySummary, 255)],
    ["custom_str3", cleanText(lineItems.join(" + "), 255)],
    ["custom_str4", cleanText(`Cell: ${cell}${instructions ? " | Note: " + instructions : ""}`, 255)],
    ["custom_str5", cleanText(company || "Home / Direct Buyer", 255)],
    ["email_confirmation", "1"],
    ["confirmation_address", ordersEmail],
  ];

  if (paymentMethod) {
    orderedPairs.push(["payment_method", paymentMethod]);
  }

  const signature = buildPayfastSignature(orderedPairs, creds.passphrase);
  const fields = [...orderedPairs, ["signature", signature]].map(([name, value]) => ({
    name,
    value,
  }));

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
  });
}

// ---------------------------------------------------------------------------
// POST /api/payfast/itn (Payfast Instant Transaction Notification Webhook)
// ---------------------------------------------------------------------------
async function handleItn(request, env) {
  const rawBody = await request.text();
  if (!rawBody) {
    return new Response("Empty ITN body", { status: 400 });
  }

  const creds = getPayfastCredentials(env);
  if (creds.error) {
    return new Response(creds.error, { status: 500 });
  }

  // Parse raw form-encoded body preserving Payfast's exact transmitted order
  const data = {};
  const sigParts = [];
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
    } else if (decodedVal !== "") {
      sigParts.push(`${key}=${pfEncode(decodedVal)}`);
    }
  }

  // 1. Verify merchant_id matches our configured account
  if (String(data.merchant_id || "").trim() !== creds.merchantId) {
    return new Response("Merchant ID mismatch", { status: 400 });
  }

  // 2. Verify MD5 signature against our passphrase
  const sigString = creds.passphrase
    ? `${sigParts.join("&")}&passphrase=${pfEncode(creds.passphrase)}`
    : sigParts.join("&");
  const expectedSignature = md5(sigString);

  if (!receivedSignature || !timingSafeEqual(expectedSignature, receivedSignature)) {
    return new Response("Invalid signature", { status: 400 });
  }

  // 3. Server-to-server validation back to Payfast
  let pfValid = false;
  try {
    const valResp = await fetch(creds.validateUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: rawBody,
    });
    const valText = (await valResp.text()).trim();
    pfValid = valResp.ok && valText === "VALID";
  } catch {
    pfValid = false;
  }

  if (!pfValid) {
    return new Response("Payfast validation failed", { status: 400 });
  }

  // 4. Notify Mzansi Bright Minds dispatch inbox on COMPLETE payment
  if (String(data.payment_status || "").toUpperCase() === "COMPLETE") {
    const web3Key = (env.WEB3FORMS_ACCESS_KEY || DEFAULT_WEB3FORMS_KEY).trim();
    const modeTag = creds.mode === "sandbox" ? "[SANDBOX TEST PAID ORDER]" : "[PAID ORDER — DISPATCH]";
    const subject = `${modeTag} ${data.m_payment_id || "Order"} — R${data.amount_gross || "0.00"} (${data.name_first || ""} ${data.name_last || ""})`;

    const fd = new FormData();
    fd.append("access_key", web3Key);
    fd.append("from_name", "Mzansi Bright Minds Payfast Checkout");
    fd.append("subject", subject);
    if (data.email_address) fd.append("replyto", data.email_address);
    fd.append("payment_status", `${data.payment_status} (${creds.mode.toUpperCase()})`);
    fd.append("order_reference", data.m_payment_id || "");
    fd.append("payfast_payment_id", data.pf_payment_id || "");
    fd.append("amount_gross_zar", `R${data.amount_gross || "0.00"}`);
    fd.append("amount_fee_zar", `R${data.amount_fee || "0.00"}`);
    fd.append("amount_net_zar", `R${data.amount_net || "0.00"}`);
    fd.append("buyer_name", `${data.name_first || ""} ${data.name_last || ""}`.trim());
    fd.append("buyer_email", data.email_address || "");
    fd.append("buyer_contact_and_notes", data.custom_str4 || "");
    fd.append("courier_service", data.custom_str1 || "");
    fd.append("delivery_destination", data.custom_str2 || "");
    fd.append("items_to_pack", data.custom_str3 || data.item_description || "");
    fd.append("buyer_organisation", data.custom_str5 || "");

    try {
      await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: fd,
      });
    } catch {
      // Do not fail Payfast ITN acknowledgement on transient notification error
    }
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

    if (url.pathname === "/api/payfast/itn" && request.method === "POST") {
      return handleItn(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};
