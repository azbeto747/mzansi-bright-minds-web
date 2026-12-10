/**
 * Mzansi Bright Minds (Pty) Ltd — Pure-JS Vector PDF Invoice Generator
 * Zero npm dependencies; runs natively in Cloudflare Workers & Node.js (<5ms).
 * Generates a crisp A4 Portrait (595.28 x 841.89 pt) Savanna Ochre Paid Invoice
 * with embedded full-colour Bilateral Brain Circular Emblem Badge JPEG.
 */

import { LOGO_W, LOGO_H, LOGO_JPEG_B64 } from "./logo-b64.js";

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// Sanitize text for WinAnsi PDF Type1 Helvetica encoding
function pdfStr(str) {
  return String(str || "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00D7/g, "x")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function rgb(hex) {
  const h = hex.replace("#", "");
  const r = (parseInt(h.slice(0, 2), 16) / 255).toFixed(4);
  const g = (parseInt(h.slice(2, 4), 16) / 255).toFixed(4);
  const b = (parseInt(h.slice(4, 6), 16) / 255).toFixed(4);
  return `${r} ${g} ${b}`;
}

function estWidth(text, fontSize, isBold) {
  const s = String(text || "");
  let units = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ("ilI.,:;!'| ".includes(c)) units += 0.28;
    else if ("fjrt()-/".includes(c)) units += 0.35;
    else if ("MWmw@%".includes(c)) units += 0.86;
    else if (c >= "A" && c <= "Z") units += 0.67;
    else if (c >= "0" && c <= "9") units += 0.56;
    else units += 0.52;
  }
  return units * fontSize * (isBold ? 1.04 : 1.0);
}

function wrapText(text, maxWidth, fontSize, isBold) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (estWidth(next, fontSize, isBold) <= maxWidth || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

function fmtZar(amount) {
  const n = Number(amount || 0);
  const fixed = n.toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `R ${withCommas}.${decPart}`;
}

/**
 * Build a complete PDF invoice and return { bytes: Uint8Array, base64: string, filename: string }.
 */
export function generateInvoicePdf(order) {
  const W = 595.28;
  const H = 841.89;
  const M = 42;
  const ops = [];

  const py = (topY) => (H - topY).toFixed(2);

  function fillRect(x, topY, w, h, hex) {
    ops.push(`${rgb(hex)} rg ${x.toFixed(2)} ${(H - topY - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  function strokeRect(x, topY, w, h, hex, lw = 0.8) {
    ops.push(`${lw} w ${rgb(hex)} RG ${x.toFixed(2)} ${(H - topY - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }

  function drawLine(x1, topY1, x2, topY2, hex, lw = 0.75) {
    ops.push(`${lw} w ${rgb(hex)} RG ${x1.toFixed(2)} ${py(topY1)} m ${x2.toFixed(2)} ${py(topY2)} l S`);
  }

  function drawText(text, x, topY, size, hex, bold = false, align = "left") {
    const clean = pdfStr(text);
    const font = bold ? "/F2" : "/F1";
    let tx = x;
    if (align === "right") tx = x - estWidth(clean, size, bold);
    else if (align === "center") tx = x - estWidth(clean, size, bold) / 2;
    ops.push(`BT ${font} ${size} Tf ${rgb(hex)} rg 1 0 0 1 ${tx.toFixed(2)} ${py(topY)} Tm (${clean}) Tj ET`);
  }

  // 1. TOP NDEBELE BRAND RIBBON
  const stripeColors = ["#D98A2B", "#2B2118", "#F4C430", "#FAF3E6", "#3E9C4F", "#2B2118"];
  const segW = W / 24;
  for (let i = 0; i < 24; i++) {
    fillRect(i * segW, 0, segW + 0.5, 10, stripeColors[i % stripeColors.length]);
  }

  // Warm Savanna Cream Header Band
  fillRect(0, 10, W, 128, "#FAF3E6");
  drawLine(0, 138, W, 138, "#D98A2B", 1.5);

  // 2. HEADER LEFT: EMBEDDED BILATERAL BRAIN LOGO + COMPANY IDENTITY
  const logoSize = 74;
  ops.push(`q ${logoSize} 0 0 ${logoSize} ${M} ${(H - 28 - logoSize).toFixed(2)} cm /Im1 Do Q`);

  const cx = M + logoSize + 14;
  drawText("MZANSI BRIGHT MINDS (PTY) LTD", cx, 46, 13.5, "#2B2118", true);
  drawText("Savanna Ochre  |  Mzansi IQ Focus & Pen Control", cx, 61, 9, "#B56B15", true);
  drawText("Boksburg, Ekurhuleni, Gauteng, South Africa", cx, 76, 8.5, "#5C4B37", false);
  drawText("Email: orders@mzansibrightminds.co.za  |  Web: www.mzansibrightminds.co.za", cx, 89, 8.3, "#5C4B37", false);
  drawText(`CIPC Reg No: ${order.companyReg || "2026/983654/07"}`, cx, 102, 8.4, "#5C4B37", true);

  // 3. HEADER RIGHT: INVOICE TITLE + PAID STAMP + METADATA
  drawText("INVOICE", W - M, 50, 22, "#2B2118", true, "right");
  fillRect(W - M - 94, 59, 94, 21, "#3E9C4F");
  drawText("PAID IN FULL", W - M - 47, 73, 9.5, "#FFFFFF", true, "center");
  drawText(`Ref: ${order.reference || "MBM-ORDER"}`, W - M, 97, 9, "#2B2118", true, "right");
  drawText(`Date: ${order.dateStr || ""}`, W - M, 110, 8.5, "#5C4B37", false, "right");
  if (order.payfastPaymentId) {
    drawText(`Payfast ID: #${order.payfastPaymentId}`, W - M, 123, 8.2, "#7A6856", false, "right");
  }

  // 4. TWO-COLUMN BUYER & COURIER DELIVERY CARDS
  const cardTop = 156;
  const cardH = 118;
  const gap = 14;
  const cardW = (W - M * 2 - gap) / 2;

  // Left card: BILL TO
  fillRect(M, cardTop, cardW, cardH, "#FFFCF6");
  strokeRect(M, cardTop, cardW, cardH, "#E2CFAF", 0.9);
  fillRect(M, cardTop, cardW, 22, "#2B2118");
  drawText("BILL TO (BUYER DETAILS)", M + 10, cardTop + 14.5, 8.5, "#F4C430", true);

  let by = cardTop + 38;
  drawText(order.buyerName || "Valued Customer", M + 10, by, 10.5, "#2B2118", true);
  by += 15;
  if (order.buyerOrg && order.buyerOrg !== "Home / Direct Buyer") {
    drawText(order.buyerOrg, M + 10, by, 8.8, "#B56B15", true);
    by += 14;
  }
  drawText(`Email: ${order.buyerEmail || "-"}`, M + 10, by, 8.6, "#4A3828", false);
  by += 13.5;
  drawText(`Cell / WhatsApp: ${order.buyerCell || "-"}`, M + 10, by, 8.6, "#4A3828", false);
  by += 13.5;
  drawText(`Payment: ${order.paymentLabel || "Payfast (Verified)"}`, M + 10, by, 8.6, "#3E9C4F", true);

  // Right card: DELIVER TO
  const rx = M + cardW + gap;
  fillRect(rx, cardTop, cardW, cardH, "#FFFCF6");
  strokeRect(rx, cardTop, cardW, cardH, "#E2CFAF", 0.9);
  fillRect(rx, cardTop, cardW, 22, "#D98A2B");
  drawText("DELIVER TO (COURIER DISPATCH)", rx + 10, cardTop + 14.5, 8.5, "#FFFFFF", true);

  let dy = cardTop + 38;
  drawText(order.courierLabel || "South African Courier", rx + 10, dy, 9.8, "#2B2118", true);
  dy += 15;
  const addrLines = wrapText(order.deliveryAddress || "-", cardW - 20, 8.6, false).slice(0, 3);
  for (const ln of addrLines) {
    drawText(ln, rx + 10, dy, 8.6, "#4A3828", false);
    dy += 13;
  }
  if (order.deliveryNotes) {
    const noteLines = wrapText(`Note: ${order.deliveryNotes}`, cardW - 20, 8.2, false).slice(0, 2);
    for (const nl of noteLines) {
      drawText(nl, rx + 10, dy, 8.2, "#7A6856", false);
      dy += 12;
    }
  }

  // 5. ITEMIZED ZAR INVOICE TABLE
  let ty = cardTop + cardH + 24;
  const tableTop = ty;
  const tableW = W - M * 2;
  const colDesc = M + 10;
  const colQty = M + 325;
  const colUnit = M + 415;
  const colTotal = W - M - 10;

  fillRect(M, ty, tableW, 26, "#2B2118");
  drawText("ITEM DESCRIPTION", colDesc, ty + 16.5, 8.5, "#FAF3E6", true);
  drawText("QTY", colQty, ty + 16.5, 8.5, "#FAF3E6", true, "right");
  drawText("UNIT PRICE", colUnit, ty + 16.5, 8.5, "#FAF3E6", true, "right");
  drawText("AMOUNT (ZAR)", colTotal, ty + 16.5, 8.5, "#F4C430", true, "right");
  ty += 26;

  const items = Array.isArray(order.items) && order.items.length
    ? order.items
    : [{
        name: order.fallbackItem || "Savanna Ochre - Mzansi IQ Kit",
        sub: "32 wipe-clean gloss pages, 8 dry-erase markers, sponge eraser",
        qty: 1,
        unitPrice: order.subtotalZar || order.totalZar || 0,
      }];

  items.forEach((it, idx) => {
    const rowH = it.sub ? 36 : 26;
    fillRect(M, ty, tableW, rowH, idx % 2 === 0 ? "#FFFFFF" : "#FAF6EE");
    drawLine(M, ty + rowH, W - M, ty + rowH, "#E6D7BE", 0.6);

    drawText(it.name, colDesc, ty + 14.5, 9.5, "#2B2118", true);
    if (it.sub) {
      drawText(it.sub, colDesc, ty + 27.5, 8, "#6F5D4B", false);
    }
    const q = Number(it.qty || 1);
    const u = Number(it.unitPrice || 0);
    drawText(String(q), colQty, ty + 15, 9.2, "#2B2118", false, "right");
    drawText(fmtZar(u), colUnit, ty + 15, 9.2, "#4A3828", false, "right");
    drawText(fmtZar(q * u), colTotal, ty + 15, 9.5, "#2B2118", true, "right");
    ty += rowH;
  });

  // Shipping row
  const shipFee = Number(order.shippingZar || 0);
  const shipRowH = 30;
  fillRect(M, ty, tableW, shipRowH, "#FFF8EA");
  drawLine(M, ty + shipRowH, W - M, ty + shipRowH, "#D98A2B", 0.9);
  drawText(`Courier Delivery - ${order.courierLabel || "Standard SA Courier"}`, colDesc, ty + 18, 9.2, "#2B2118", true);
  drawText("1", colQty, ty + 18, 9.2, "#2B2118", false, "right");
  drawText(shipFee === 0 ? "FREE" : fmtZar(shipFee), colUnit, ty + 18, 9.2, shipFee === 0 ? "#3E9C4F" : "#4A3828", shipFee === 0, "right");
  drawText(shipFee === 0 ? "R 0.00" : fmtZar(shipFee), colTotal, ty + 18, 9.5, shipFee === 0 ? "#3E9C4F" : "#2B2118", true, "right");
  ty += shipRowH;

  strokeRect(M, tableTop, tableW, ty - tableTop, "#D9C5A4", 0.9);

  // 6. TOTALS SUMMARY BOX (RIGHT) + VERIFIED STAMP BOX (LEFT)
  ty += 18;
  const totalsTop = ty;
  const sumW = 236;
  const sumX = W - M - sumW;
  const subtotal = Number(order.subtotalZar !== undefined ? order.subtotalZar : Math.max(0, Number(order.totalZar || 0) - shipFee));
  const grandTotal = Number(order.totalZar !== undefined ? order.totalZar : subtotal + shipFee);

  drawText("Items Subtotal", sumX, ty + 11, 9.2, "#5C4B37", false);
  drawText(fmtZar(subtotal), W - M, ty + 11, 9.5, "#2B2118", true, "right");
  ty += 18;

  drawText("Courier Shipping", sumX, ty + 11, 9.2, "#5C4B37", false);
  drawText(shipFee === 0 ? "FREE (R 0.00)" : fmtZar(shipFee), W - M, ty + 11, 9.5, shipFee === 0 ? "#3E9C4F" : "#2B2118", true, "right");
  ty += 22;

  fillRect(sumX - 10, ty + 4, sumW + 10, 36, "#2B2118");
  strokeRect(sumX - 10, ty + 4, sumW + 10, 36, "#F4C430", 1.5);
  drawText("TOTAL PAID (ZAR)", sumX + 2, ty + 25.5, 10, "#F4C430", true);
  drawText(fmtZar(grandTotal), W - M - 8, ty + 26.5, 14, "#FFFFFF", true, "right");

  // Verified Payfast Box on the left aligned cleanly with totals
  fillRect(M, totalsTop, 248, 82, "#F2FAF4");
  strokeRect(M, totalsTop, 248, 82, "#3E9C4F", 1.0);
  drawText("PAYMENT VERIFIED BY PAYFAST", M + 12, totalsTop + 18, 8.8, "#217332", true);
  drawText("Status: COMPLETE (Paid in Full)", M + 12, totalsTop + 34, 8.6, "#2B2118", true);
  drawText("Dispatch: 1-2 business days from Boksburg.", M + 12, totalsTop + 49, 8.2, "#4A3828", false);
  drawText("Tracking / Pudo PIN sent via SMS & email.", M + 12, totalsTop + 63, 8.2, "#4A3828", false);
  drawText("Keep this PDF as your official proof of purchase.", M + 12, totalsTop + 75, 7.6, "#6F5D4B", false);

  // 7. FREE PARENT & TEACHER CAPS GUIDE BONUS BANNER
  const guideY = 660;
  fillRect(M, guideY, tableW, 76, "#FAF3E6");
  strokeRect(M, guideY, tableW, 76, "#D98A2B", 1.2);
  fillRect(M, guideY, 8, 76, "#D98A2B");
  drawText("YOUR FREE BONUS: GRADE R-3 CAPS GUIDE & FULL ANSWER KEY", M + 20, guideY + 21, 10, "#B56B15", true);
  drawText("While your Savanna Ochre kit is on its way, download your free 10-Minute Daily Focus Routine,", M + 20, guideY + 38, 8.8, "#2B2118", false);
  drawText("CAPS Foundation Phase Mapping Sheet, and complete 31-Sheet Answer Key anytime at:", M + 20, guideY + 51, 8.8, "#2B2118", false);
  drawText("https://www.mzansibrightminds.co.za/iq-guide", M + 20, guideY + 66, 9.6, "#217332", true);

  // 8. FOOTER
  drawLine(M, 768, W - M, 768, "#DFCBB0", 0.8);
  drawText("Sawubona  |  Dumela  |  Molweni  |  Thobela  |  Hallo", W / 2, 786, 9.5, "#B56B15", true, "center");
  drawText("Thank you for supporting proudly South African screen-free education!", W / 2, 800, 8.5, "#4A3828", false, "center");
  drawText("Enquiries & Support: orders@mzansibrightminds.co.za  |  Mzansi Bright Minds (Pty) Ltd, Ekurhuleni, Gauteng", W / 2, 813, 7.8, "#7A6856", false, "center");

  for (let i = 0; i < 24; i++) {
    fillRect(i * segW, H - 8, segW + 0.5, 8, stripeColors[i % stripeColors.length]);
  }

  // Assemble binary PDF 1.4 with exact xref offsets
  const contentStr = ops.join("\n") + "\n";
  const enc = new TextEncoder();
  const contentBytes = enc.encode(contentStr);
  const logoBytes = base64ToBytes(LOGO_JPEG_B64);

  const chunks = [];
  let offset = 0;
  const pushStr = (s) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    offset += b.length;
  };

  const offsets = [0];

  pushStr("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  offsets.push(offset);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets.push(offset);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
    `/Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Im1 6 0 R >> >> ` +
    `/Contents 7 0 R >>\nendobj\n`
  );

  offsets.push(offset);
  pushStr("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");

  offsets.push(offset);
  pushStr("5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");

  offsets.push(offset);
  pushStr(
    `6 0 obj\n<< /Type /XObject /Subtype /Image /Width ${LOGO_W} /Height ${LOGO_H} ` +
    `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`
  );
  pushBytes(logoBytes);
  pushStr("\nendstream\nendobj\n");

  offsets.push(offset);
  pushStr(`7 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr("endstream\nendobj\n");

  const xrefOffset = offset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    pushStr(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
  }

  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const finalBytes = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    finalBytes.set(c, pos);
    pos += c.length;
  }

  const safeRef = String(order.reference || "ORDER").replace(/[^A-Za-z0-9_-]/g, "");
  return {
    bytes: finalBytes,
    base64: bytesToBase64(finalBytes),
    filename: `Mzansi_Bright_Minds_Invoice_${safeRef}.pdf`,
  };
}
