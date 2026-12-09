/* ==========================================================================
   Mzansi Bright Minds — Savanna Ochre Interactive Application Logic
   ========================================================================== */

(function () {
  // Asset resolver: supports either relative WebP files or inlined data URIs in standalone build
  const ASSET_MAP = window.__SAVANNA_ASSETS__ || {};
  function assetUrl(key) {
    return ASSET_MAP[key] || ('assets/' + key + '.webp');
  }

  // --------------------------------------------------------------------------
  // 1. MULTI-TAB NAVIGATION WITH URL HASH SYNC
  // --------------------------------------------------------------------------
  const validTabs = ['home', 'peek-inside', 'schools-caps', 'pricing', 'contact'];

  function switchTab(tabId, updateHash) {
    if (typeof updateHash === 'undefined') updateHash = true;
    if (!validTabs.includes(tabId)) tabId = 'home';

    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.id === 'panel-' + tabId);
    });

    document.querySelectorAll('.main-tab-btn').forEach(function (btn) {
      const active = btn.dataset.mainTab === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (updateHash && window.location.hash !== '#' + tabId) {
      try {
        history.pushState(null, '', '#' + tabId);
      } catch (e) {
        // Ignore history restrictions in sandboxed iframe previews
      }
    }

    if (tabId === 'peek-inside') {
      requestAnimationFrame(resizeWipeCanvas);
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  window.switchTab = switchTab;

  window.addEventListener('hashchange', function () {
    const hashTab = window.location.hash.replace('#', '');
    switchTab(validTabs.includes(hashTab) ? hashTab : 'home', false);
  });

  window.openSchoolQuoteTab = function () {
    setFormMode('school');
    switchTab('contact');
  };

  // --------------------------------------------------------------------------
  // 2. HERO BOX FLIP (FRONT PANEL <-> BACK PANEL) & LIGHTBOX
  // --------------------------------------------------------------------------
  let activeBoxSide = 'front';
  const boxImg = document.getElementById('hero-box-img');
  const boxCaption = document.getElementById('hero-box-caption');

  function setBoxSide(side) {
    activeBoxSide = side === 'back' ? 'back' : 'front';
    if (boxImg) {
      boxImg.src = assetUrl(activeBoxSide === 'front' ? 'front_panel' : 'back_cover');
      boxImg.alt = activeBoxSide === 'front'
        ? 'Savanna Ochre Outer Packaging Front Panel showcasing IQ 03 Cipher, IQ 08 9-Grid Memory, and IQ 13 Ndebele Geometry'
        : 'Savanna Ochre Outer Packaging Back Panel with CAPS alignment, Paediatric OT clinical review seal, CPA kit contents, 0-3 safety symbol, and GS1 barcode';
    }
    if (boxCaption) {
      boxCaption.innerHTML = activeBoxSide === 'front'
        ? '<strong>Outer Box Front Panel:</strong> Features real IQ 03, IQ 08 &amp; IQ 13 previews + Big 5 Mzansi artwork.'
        : '<strong>Outer Box Back Panel:</strong> CAPS summary, Paediatric OT seal, CPA contents, ISO 8124 0–3 warning &amp; GS1 barcode.';
    }
    document.querySelectorAll('.flip-btn').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.side === activeBoxSide);
    });
  }
  window.setBoxSide = setBoxSide;

  // Lightbox
  const lightbox = document.getElementById('lightbox-modal');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxTitle = document.getElementById('lightbox-title');

  window.openLightbox = function (src, title) {
    if (!lightbox || !lightboxImg) return;
    lightboxImg.src = src;
    lightboxImg.alt = title || 'Savanna Ochre Preview';
    if (lightboxTitle) lightboxTitle.textContent = title || 'Savanna Ochre Artwork Preview';
    lightbox.classList.remove('is-hidden');
  };

  window.closeLightbox = function () {
    if (lightbox) lightbox.classList.add('is-hidden');
  };

  window.openHeroLightbox = function () {
    const src = assetUrl(activeBoxSide === 'front' ? 'front_panel' : 'back_cover');
    const title = activeBoxSide === 'front'
      ? 'Outer Packaging — Front Panel (A4 Landscape · 297 × 210 mm + 3 mm Bleed)'
      : 'Outer Packaging — Retail & Compliance Back Panel (CAPS · Paediatric OT · CPA · GS1)';
    openLightbox(src, title);
  };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeLightbox();
      closeDrawer();
    }
  });

  // --------------------------------------------------------------------------
  // 3. PEEK INSIDE — ALL 10 COGNITIVE CATEGORIES + INTERACTIVE WIPE-CLEAN CANVAS
  // --------------------------------------------------------------------------
  const peekSheets = [
    {
      key: 'page_03',
      tab: 'IQ 03 · Park Cipher',
      title: 'IQ Cipher 03 — SA Park Ranger 2D Matrix',
      grade: 'Grade 1 – Grade 3',
      caps: 'CAPS: Mathematics (Patterns & Coding)',
      desc: 'Learners cross-reference shapes and colours in a 2D lookup table to crack 6 South African national park ranger tags (Kruger, Addo, Kgalagadi, Mapungubwe, Hluhluwe, Table Mountain).',
      sheets: 'Category 1: IQ 01 (Imibala 5-Colour Cipher), IQ 02 (Ndebele Code Pyramid), IQ 03 (SA Park Ranger Tags)'
    },
    {
      key: 'page_08',
      tab: 'IQ 08 · 9-Grid Memory',
      title: 'IQ 9-Grid 08 — Kgalagadi Spatial Memory',
      grade: 'Grade 1 – Grade 3',
      caps: 'CAPS: Working Memory & Spatial Position',
      desc: 'Children memorise where numbers 1–9 live in the 3×3 key, then connect unmarked dots in sequence from memory — building visual-spatial working memory and pre-coding focus.',
      sheets: 'Category 3: IQ 07 (2×2 Quadrant Anchor Cipher), IQ 08 (3×3 Number Grid), IQ 09 (3×3 MZANSI Letter Matrix)'
    },
    {
      key: 'page_13',
      tab: 'IQ 13 · Geometry',
      title: 'IQ Geometry 13 — Ndebele Emblem Builder',
      grade: 'Grade R – Grade 2',
      caps: 'CAPS: Space & Shape (2D Deconstruction)',
      desc: 'Inspect each bold composite Ndebele emblem on the left and connect it to the exact set of loose geometric building blocks on the right — strengthening part-whole visual perception.',
      sheets: 'Category 5: IQ 13 (3-Piece Ndebele Emblems), IQ 14 (4-Piece SA Heritage Crests), IQ 15 (Geometric Shield Copying)'
    },
    {
      key: 'page_29',
      tab: 'IQ 29 · Twin Corridors',
      title: 'IQ Bilateral 29 — Drakensberg Twin Corridors',
      grade: 'Grade R – Grade 3',
      caps: 'CAPS: Bilateral Integration & Midline Sync',
      desc: 'Hold two dry-erase markers at once and guide left and right hands simultaneously through mirrored Drakensberg corridors from Start to Finish — the signature two-handed brain gym mechanic.',
      sheets: 'Category 10: IQ 28 (Bilateral Mirror & Split-Brain), IQ 29 (Drakensberg Twin Corridors), IQ 30 (Kruger Labyrinth), IQ 31 (Boss Sprint)'
    },
    {
      key: 'page_04',
      tab: 'IQ 04 · Cape Compass',
      title: 'IQ Compass 04 — Cape Point Directions',
      grade: 'Grade R – Grade 2',
      caps: 'CAPS: Orientation & Cardinal Directions',
      desc: 'Decode North, East, South, and West arrows using the Cape Point compass key and colour-code each dial accurately — training spatial rotation and directional fluency.',
      sheets: 'Category 2: IQ 04 (Cape Point 4-Way Compass), IQ 05 (Drakensberg Diagonal Wind Rose), IQ 06 (Ndebele Corner Brackets)'
    },
    {
      key: 'page_12',
      tab: 'IQ 12 · Mzansi Words',
      title: 'IQ Words 12 — Multilingual Mzansi Trails',
      grade: 'Grade 1 – Grade 3',
      caps: 'CAPS: Home / FAL Language & Sequencing',
      desc: 'Scan scrambled letter circles to trace iconic South African words — SAWUBONA, DUMELA, and PROTEA — in order without losing visual tracking.',
      sheets: 'Category 4: IQ 10 (6-Step Colour-Dot Chains), IQ 11 (Scrambled Number & Alphabet Trails), IQ 12 (Multilingual Mzansi Words)'
    },
    {
      key: 'page_18',
      tab: 'IQ 18 · Protea Search',
      title: 'IQ Search 18 — King Protea & Zulu Shield',
      grade: 'Grade R – Grade 2',
      caps: 'CAPS: Figure-Ground & Visual Scanning',
      desc: 'Follow the number-colour legend to dot 32 hidden targets arranged around a King Protea blossom and a geometric Zulu shield — building sustained visual attention.',
      sheets: 'Category 6: IQ 16 (Tangled Tracking Wheels), IQ 17 (Limpopo Baobab Decision Trees), IQ 18 (Protea & Zulu Shield Search)'
    },
    {
      key: 'page_19',
      tab: 'IQ 19 · Big 5 Overlay',
      title: 'IQ Cancel 19 — Big 5 Stroke-Overlay Grid',
      grade: 'Grade 1 – Grade 3',
      caps: 'CAPS: Executive Attention & Inhibition',
      desc: 'Scan 24 safari cells rapidly and mark each Big 5 animal with its exact rule stroke (Lion /, Elephant X, Zebra \\, Rhino +) without making impulsive errors.',
      sheets: 'Category 7: IQ 19 (Big 5 24-Cell Grid), IQ 20 (Mzansi Heritage Grid), IQ 21 (12 Colour-Coded Ndebele Stroke Strips)'
    },
    {
      key: 'page_22',
      tab: 'IQ 22 · Lion Symmetry',
      title: 'IQ Symmetry 22 — iBhubesi Lion Grid',
      grade: 'Grade 2 – Grade 3',
      caps: 'CAPS: Line of Symmetry & Grid Counting',
      desc: 'Count squares accurately across a 16×10 coordinate grid to mirror the geometric Big 5 Lion (iBhubesi) across the red symmetry axis.',
      sheets: 'Category 8: IQ 22 (iBhubesi Lion Grid), IQ 23 (Elephant & Protea Dual Symmetry), IQ 24 (6×6 Coordinate Pixel Mosaic)'
    },
    {
      key: 'page_26',
      tab: 'IQ 26 · Schulte Focus',
      title: 'IQ Schulte 26 — Speed Grid & Colour Switch',
      grade: 'Grade 2 – Grade 3',
      caps: 'CAPS: Peripheral Scanning & Set-Shifting',
      desc: 'Find numbers 1–25 in rapid order on the left Schulte grid, then alternate Ochre ↔ Blue ascending numbers on the right to train executive cognitive flexibility.',
      sheets: 'Category 9: IQ 25 (Mapungubwe 4×4 Dot-Matrix Copying), IQ 26 (Schulte 1–25 & Colour Switch), IQ 27 (Mental Math Decoder)'
    },
    {
      key: 'page_30',
      tab: 'IQ 30 · Kruger Maze',
      title: 'IQ Labyrinth 30 — Kruger Checkpoint Maze',
      grade: 'Grade 1 – Grade 3',
      caps: 'CAPS: Planning & Impulse Control',
      desc: 'Drive from Start to Camp collecting numbered Suns 1 → 2 → 3 → 4 in exact sequence while avoiding crocodiles — a verified solvable executive-planning labyrinth.',
      sheets: 'Category 10: IQ 28 (Bilateral Sync), IQ 29 (Drakensberg Twin Corridors), IQ 30 (Kruger Labyrinth), IQ 31 (Master Boss Sprint)'
    },
    {
      key: 'page_31',
      tab: 'IQ 31 · Boss Sprint',
      title: 'IQ Boss Sprint 31 — Master Mzansi Ranger',
      grade: 'Grade 2 – Grade 3',
      caps: 'CAPS: Multi-Skill Timed Assessment',
      desc: 'A thrilling 3-part finale combining a Raven-style IQ Logic Matrix, a rapid colour-dot sequence, and a mirror-flip shield drill — complete with a wipe-clean timer and 5 Big 5 Ranger Stars.',
      sheets: 'Page 32 Finale · Pairs with Workbook Front Cover (Page 1) for 32 exact wipe-clean pages (16 double-sided cards).'
    },
    {
      key: 'cover',
      tab: 'Workbook Cover',
      title: 'Page 1 — Savanna Ochre Wipe-Clean Cover',
      grade: 'Ages 4–8+ · Grades R–3',
      caps: '16 Double-Sided Gloss-Laminated A4 Cards',
      desc: 'Includes a reusable wipe-clean Ranger Name box, multilingual South African greetings, Big 5 characters, and a clean top 20 mm binder-ring safe zone.',
      sheets: '32 Pure Workbook Pages (Page 1 Cover + Pages 2–32 IQ Sheets 01–31) — commercial compliance printed on the outer retail box.'
    }
  ];

  let activePeekKey = 'page_03';
  const selectorEl = document.getElementById('peek-selector');
  const peekImg = document.getElementById('peek-sheet-img');

  if (selectorEl) {
    selectorEl.innerHTML = peekSheets.map(function (s) {
      return '<button type="button" class="peek-subtab" data-peek="' + s.key + '">' + s.tab + '</button>';
    }).join('');

    selectorEl.addEventListener('click', function (e) {
      const btn = e.target.closest('.peek-subtab');
      if (btn) renderPeek(btn.dataset.peek);
    });
  }

  function renderPeek(key) {
    const item = peekSheets.find(function (s) { return s.key === key; }) || peekSheets[0];
    activePeekKey = item.key;

    if (peekImg) {
      peekImg.src = assetUrl(item.key);
      peekImg.alt = item.title;
    }
    document.getElementById('peek-title').textContent = item.title;
    document.getElementById('peek-grade').textContent = item.grade;
    document.getElementById('peek-caps').textContent = item.caps;
    document.getElementById('peek-desc').textContent = item.desc;
    document.getElementById('peek-sheets').textContent = item.sheets;

    document.querySelectorAll('.peek-subtab').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.peek === item.key);
    });

    clearWipeCanvas();
  }
  window.renderPeek = renderPeek;

  window.openActivePeekLightbox = function () {
    const item = peekSheets.find(function (s) { return s.key === activePeekKey; }) || peekSheets[0];
    openLightbox(assetUrl(item.key), item.title);
  };

  // Interactive Dry-Erase Marker Canvas on Peek Inside
  const canvas = document.getElementById('wipe-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  let markerColor = '#2573A7';
  let drawing = false;
  let lastPt = null;

  function resizeWipeCanvas() {
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  function clearWipeCanvas() {
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width || canvas.width, rect.height || canvas.height);
  }
  window.clearWipeCanvas = clearWipeCanvas;

  function getCanvasPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  if (canvas && ctx) {
    if (peekImg) {
      peekImg.addEventListener('load', resizeWipeCanvas);
    }
    window.addEventListener('resize', resizeWipeCanvas);

    function startDraw(e) {
      e.preventDefault();
      if (!canvas.width) resizeWipeCanvas();
      drawing = true;
      lastPt = getCanvasPoint(e);
      ctx.beginPath();
      ctx.fillStyle = markerColor;
      ctx.arc(lastPt.x, lastPt.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    function moveDraw(e) {
      if (!drawing) return;
      e.preventDefault();
      const pt = getCanvasPoint(e);
      ctx.beginPath();
      ctx.strokeStyle = markerColor;
      ctx.lineWidth = 4.5;
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      lastPt = pt;
    }

    function endDraw() {
      drawing = false;
      lastPt = null;
    }

    canvas.addEventListener('mousedown', startDraw);
    window.addEventListener('mousemove', moveDraw);
    window.addEventListener('mouseup', endDraw);
    canvas.addEventListener('touchstart', startDraw, { passive: false });
    canvas.addEventListener('touchmove', moveDraw, { passive: false });
    window.addEventListener('touchend', endDraw);
  }

  document.querySelectorAll('.swatch-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      markerColor = btn.dataset.color || '#2573A7';
      document.querySelectorAll('.swatch-btn').forEach(function (b) {
        b.classList.toggle('is-selected', b === btn);
      });
    });
  });

  // --------------------------------------------------------------------------
  // 4. SCHOOLS & CAPS INTERACTIVE GRADE FILTER TABLE (31 IQ SHEETS)
  // --------------------------------------------------------------------------
  const capsRows = [
    {
      subject: 'Mathematics (Space & Shape)',
      sheets: 'Compass 04–05, Corners 06, Geometry 13–15, Symmetry 22–23, Coordinates 24, Dot Matrix 25',
      grades: ['R', '1', '2-3', 'ot'],
      label: 'Gr R – Gr 3',
      outcome: 'Cardinal and diagonal orientation, 2D shape decomposition, line of symmetry, A–F coordinate graphing, and 4×4 spatial copying.'
    },
    {
      subject: 'Mathematics (Patterns & Numbers)',
      sheets: 'Cipher 01–03, Quadrant 07, Sequence 10–11, Baobab Tree Path 17, Math Code 27',
      grades: ['R', '1', '2-3', 'ot'],
      label: 'Gr R – Gr 3',
      outcome: 'Colour-shape coding, 2D SA Park Ranger lookup tables, sequential ordering (1–25), and multi-step arithmetic comparisons (<, =, >).'
    },
    {
      subject: 'Home / FAL Language (Perceptual)',
      sheets: 'Words 12 (Sawubona · Dumela · Protea), Tracking 16, Search 18, Cancel 19–20, Patterns 21, 9-Grid 09',
      grades: ['R', '1', '2-3', 'ot'],
      label: 'Gr R – Gr 3',
      outcome: 'Oculomotor eye-tracking, figure-ground cancellation, pre-writing Ndebele craft strokes, and multilingual South African vocabulary.'
    },
    {
      subject: 'Life Skills (Perceptual-Motor)',
      sheets: 'Bilateral 28–29 (Drakensberg Twin Corridors), Labyrinth 30 (Kruger Maze), Boss Sprint 31',
      grades: ['R', '1', '2-3', 'ot'],
      label: 'Gr R – Gr 3',
      outcome: 'Two-handed bilateral integration, midline crossing, South African national parks & Big 5 wildlife, path planning, and impulse inhibition.'
    },
    {
      subject: 'Executive Function & Working Memory',
      sheets: '9-Grid Memory 08–09, Schulte 26 (1–25 & Colour Switch), Math Code 27, Boss Sprint 31',
      grades: ['2-3', 'ot'],
      label: 'Gr 2–3 / OT',
      outcome: 'Spatial working memory without visual prompts, rapid peripheral eye scanning, Raven-style logic matrices, and cognitive set-shifting.'
    }
  ];

  function renderCaps(filter) {
    const tbody = document.getElementById('caps-table-body');
    if (!tbody) return;
    const rows = filter === 'all' ? capsRows : capsRows.filter(function (r) { return r.grades.includes(filter); });
    tbody.innerHTML = rows.map(function (r) {
      return (
        '<tr>' +
          '<td>' + r.subject + '</td>' +
          '<td>' + r.sheets + '</td>' +
          '<td><span class="grade-pill">' + r.label + '</span></td>' +
          '<td>' + r.outcome + '</td>' +
        '</tr>'
      );
    }).join('');

    document.querySelectorAll('.grade-filter-btn').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.grade === filter);
    });
  }

  document.querySelectorAll('.grade-filter-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      renderCaps(btn.dataset.grade);
    });
  });

  // --------------------------------------------------------------------------
  // 5. PERSISTENT QUOTE / ORDER DRAWER & CLASSROOM SAVINGS ESTIMATOR
  // --------------------------------------------------------------------------
  const catalog = {
    home_kit: { id: 'home_kit', name: 'Home / Educator Evaluation Kit (1 Learner)', price: 249, note: '1 boxed kit · 32 wipe-clean pages (16 cards) + 8 markers' },
    classroom_pack: { id: 'classroom_pack', name: '10-Learner Classroom Pack', price: 2190, note: '10 complete kits + storage tub + Printed Teacher CAPS Guide' },
    grade_bundle: { id: 'grade_bundle', name: 'Grade Bundle (30 Learners)', price: 6150, note: '3 × 10-Learner Packs + 24 spare markers + Section 21 quote pack' }
  };

  const cart = {};
  const drawer = document.getElementById('quote-drawer');
  const backdrop = document.getElementById('drawer-backdrop');

  function formatZAR(val) {
    return 'R' + Number(val).toLocaleString('en-ZA');
  }

  function openDrawer() {
    if (backdrop) backdrop.classList.remove('is-hidden');
    if (drawer) drawer.classList.add('is-open');
  }

  function closeDrawer() {
    if (backdrop) backdrop.classList.add('is-hidden');
    if (drawer) drawer.classList.remove('is-open');
  }
  window.openDrawer = openDrawer;
  window.closeDrawer = closeDrawer;

  const openDrawerBtn = document.getElementById('open-drawer-btn');
  const closeDrawerBtn = document.getElementById('close-drawer-btn');
  if (openDrawerBtn) openDrawerBtn.addEventListener('click', openDrawer);
  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', closeDrawer);
  if (backdrop) backdrop.addEventListener('click', closeDrawer);

  window.addToCart = function (id, qty) {
    qty = qty || 1;
    cart[id] = (cart[id] || 0) + qty;
    if (id === 'classroom_pack' || id === 'grade_bundle') {
      setFormMode('school');
    }
    renderCart();
    openDrawer();
  };

  window.updateQty = function (id, delta) {
    if (!cart[id]) return;
    cart[id] += delta;
    if (cart[id] <= 0) delete cart[id];
    renderCart();
  };

  window.removeItem = function (id) {
    delete cart[id];
    renderCart();
  };

  function getCartSummaryPlain() {
    const keys = Object.keys(cart);
    if (keys.length === 0) return 'General enquiry (no specific pack selected yet)';
    let subtotal = 0;
    const lines = keys.map(function (k) {
      const item = catalog[k];
      const lineTotal = item.price * cart[k];
      subtotal += lineTotal;
      return '- ' + cart[k] + 'x ' + item.name + ' (' + formatZAR(lineTotal) + ')';
    });
    lines.push('Estimated Subtotal: ' + formatZAR(subtotal) + ' (ZAR)');
    return lines.join('\n');
  }

  function renderCart() {
    const keys = Object.keys(cart);
    const drawerItemsEl = document.getElementById('drawer-items');
    const contactSummaryEl = document.getElementById('contact-cart-summary');
    let totalCount = 0;
    let subtotal = 0;

    if (keys.length === 0) {
      if (drawerItemsEl) {
        drawerItemsEl.innerHTML =
          '<div class="drawer-empty">' +
            '<p style="font-family:var(--font-display);font-weight:700;font-size:1.05rem;">Your quote list is empty</p>' +
            '<p style="font-size:0.82rem;color:var(--ink-muted);margin-top:6px;">Open <strong>Packs &amp; Pricing</strong> to add Home Kits or Classroom Packs.</p>' +
          '</div>';
      }
      if (contactSummaryEl) {
        contactSummaryEl.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">' +
            '<div><strong>No packs selected yet</strong><div style="font-size:0.78rem;color:var(--ink-muted);margin-top:2px;">Submit a general enquiry below, or pick packs first.</div></div>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="switchTab(\'pricing\')">Browse Packs</button>' +
          '</div>';
      }
    } else {
      if (drawerItemsEl) {
        drawerItemsEl.innerHTML = keys.map(function (k) {
          const item = catalog[k];
          const qty = cart[k];
          totalCount += qty;
          subtotal += item.price * qty;
          return (
            '<div class="drawer-item">' +
              '<div class="drawer-item-top">' +
                '<div><h4>' + item.name + '</h4><p>' + item.note + '</p></div>' +
                '<button type="button" onclick="removeItem(\'' + k + '\')" aria-label="Remove item" style="color:var(--ink-subtle);font-weight:800;">✕</button>' +
              '</div>' +
              '<div class="drawer-item-bottom">' +
                '<span style="font-size:0.82rem;font-weight:700;color:var(--ochre-dark);">' + formatZAR(item.price) + ' each</span>' +
                '<div class="qty-controls">' +
                  '<button type="button" class="qty-btn" onclick="updateQty(\'' + k + '\', -1)">−</button>' +
                  '<span style="min-width:22px;text-align:center;font-weight:700;font-size:0.9rem;">' + qty + '</span>' +
                  '<button type="button" class="qty-btn" onclick="updateQty(\'' + k + '\', 1)">+</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          );
        }).join('');
      }

      if (contactSummaryEl) {
        const listHtml = keys.map(function (k) {
          return '<li><strong>' + cart[k] + '×</strong> ' + catalog[k].name + ' (' + formatZAR(catalog[k].price * cart[k]) + ')</li>';
        }).join('');
        contactSummaryEl.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
            '<strong style="font-size:0.76rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--ochre-dark);">Selected Packs in Quote</strong>' +
            '<strong style="font-family:var(--font-display);font-size:1.1rem;">' + formatZAR(subtotal) + '</strong>' +
          '</div>' +
          '<ul style="padding-left:18px;font-size:0.82rem;color:var(--ink-muted);display:flex;flex-direction:column;gap:4px;">' + listHtml + '</ul>';
      }
    }

    const badge = document.getElementById('cart-badge');
    const subEl = document.getElementById('drawer-subtotal');
    if (badge) badge.textContent = totalCount;
    if (subEl) subEl.textContent = formatZAR(subtotal);
  }

  window.proceedToQuoteForm = function () {
    closeDrawer();
    switchTab('contact');
  };

  // Classroom Mix Estimator
  const learnerSlider = document.getElementById('learner-slider');
  let recommendedMix = { grade_bundle: 1, classroom_pack: 0, home_kit: 0 };

  function updateEstimator() {
    if (!learnerSlider) return;
    const learners = parseInt(learnerSlider.value, 10) || 30;
    document.getElementById('learner-count-readout').textContent = learners + (learners === 1 ? ' Learner' : ' Learners');

    // Find lowest-cost exact-or-greater combination of bundles
    let bestCost = Infinity;
    let best = { grade_bundle: 0, classroom_pack: 0, home_kit: learners };

    for (let g = 0; g <= Math.ceil(learners / 30); g++) {
      const remAfterG = Math.max(0, learners - g * 30);
      for (let c = 0; c <= Math.ceil(remAfterG / 10); c++) {
        const remAfterC = Math.max(0, remAfterG - c * 10);
        const cost = g * 6150 + c * 2190 + remAfterC * 249;
        if (cost < bestCost) {
          bestCost = cost;
          best = { grade_bundle: g, classroom_pack: c, home_kit: remAfterC };
        }
      }
    }

    recommendedMix = best;
    const parts = [];
    if (best.grade_bundle) parts.push(best.grade_bundle + '× Grade Bundle (30)');
    if (best.classroom_pack) parts.push(best.classroom_pack + '× Classroom Pack (10)');
    if (best.home_kit) parts.push(best.home_kit + '× Home Kit (1)');

    const retailFull = learners * 249;
    const saved = Math.max(0, retailFull - bestCost);
    const perLearner = Math.round(bestCost / learners);

    document.getElementById('estimator-mix').textContent = parts.join(' + ');
    document.getElementById('estimator-total').textContent = formatZAR(bestCost);
    document.getElementById('estimator-sub').textContent =
      '≈ ' + formatZAR(perLearner) + ' per learner' + (saved > 0 ? ' · Save ' + formatZAR(saved) + ' vs. single kits' : '');
  }

  if (learnerSlider) {
    learnerSlider.addEventListener('input', updateEstimator);
  }

  window.addRecommendedMix = function () {
    Object.keys(recommendedMix).forEach(function (k) {
      if (recommendedMix[k] > 0) {
        cart[k] = (cart[k] || 0) + recommendedMix[k];
      }
    });
    if (recommendedMix.grade_bundle || recommendedMix.classroom_pack) {
      setFormMode('school');
    }
    renderCart();
    openDrawer();
  };

  // --------------------------------------------------------------------------
  // 6. ORDER & CONTACT FORM (WEB3FORMS LIVE SUBMIT) + FAQ
  // --------------------------------------------------------------------------
  const WEB3FORMS_ACCESS_KEY = '56b9c1de-46ec-437d-9ea3-ab7be4b21724';
  let formMode = 'parent';

  function setFormMode(mode) {
    formMode = mode === 'school' ? 'school' : 'parent';
    const parentBtn = document.getElementById('toggle-parent');
    const schoolBtn = document.getElementById('toggle-school');
    const schoolFields = document.getElementById('school-extra-fields');
    const schoolInput = document.getElementById('f-school-name');
    const submitBtn = document.getElementById('main-submit-btn');

    if (parentBtn) parentBtn.classList.toggle('is-active', formMode === 'parent');
    if (schoolBtn) schoolBtn.classList.toggle('is-active', formMode === 'school');

    if (formMode === 'school') {
      if (schoolFields) schoolFields.classList.remove('is-hidden');
      if (schoolInput) schoolInput.setAttribute('required', 'required');
      if (submitBtn) submitBtn.textContent = 'Send Formal Section 21 / CSD School Quote Request';
    } else {
      if (schoolFields) schoolFields.classList.add('is-hidden');
      if (schoolInput) schoolInput.removeAttribute('required');
      if (submitBtn) submitBtn.textContent = 'Submit Parent Order Inquiry';
    }
  }
  window.setFormMode = setFormMode;

  let lastQuoteText = '';
  const orderForm = document.getElementById('main-order-form');
  if (orderForm) {
    orderForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const botcheck = document.getElementById('f-botcheck');
      if (botcheck && botcheck.checked) return;

      const submitBtn = document.getElementById('main-submit-btn');
      const prevLabel = submitBtn ? submitBtn.textContent : '';
      const ref = 'MBM-2026-' + String(Math.floor(1000 + Math.random() * 9000));
      const name = document.getElementById('f-name').value.trim();
      const phone = document.getElementById('f-phone').value.trim();
      const email = document.getElementById('f-email').value.trim();
      const school = document.getElementById('f-school-name').value.trim();
      const province = document.getElementById('f-province').value;
      const qty = document.getElementById('f-pack-qty').value;
      const notes = document.getElementById('f-notes').value.trim();
      const cartPlain = getCartSummaryPlain();
      const subtotalStr = (document.getElementById('drawer-subtotal') || {}).textContent || 'R0';
      const typeLabel = formMode === 'school' ? 'Formal Section 21 / CSD School Quote' : 'Parent Order Inquiry';

      const lines = [
        'SAVANNA OCHRE — MZANSI BRIGHT MINDS (PTY) LTD',
        'Reference: ' + ref,
        'Type: ' + typeLabel,
        'Name: ' + name,
        'Phone / WhatsApp: ' + phone,
        'Email: ' + email
      ];
      if (formMode === 'school') {
        lines.push('School / Centre: ' + school + ' (' + province + ')');
        if (qty) lines.push('Estimated Packs: ' + qty);
      }
      lines.push('', 'Selected Packs:', cartPlain);
      if (notes) lines.push('', 'Notes: ' + notes);

      lastQuoteText = lines.join('\n');

      const subject = formMode === 'school'
        ? '[Section 21 School Quote] ' + school + ' (' + ref + ')'
        : '[Parent Order] ' + name + ' (' + ref + ')';

      const fd = new FormData();
      fd.append('access_key', WEB3FORMS_ACCESS_KEY);
      fd.append('from_name', 'Mzansi Bright Minds Website');
      fd.append('subject', subject);
      fd.append('replyto', email);
      fd.append('reference', ref);
      fd.append('inquiry_type', typeLabel);
      fd.append('name', name);
      fd.append('phone_whatsapp', phone);
      fd.append('email', email);
      fd.append('school_or_centre', formMode === 'school' ? school : 'N/A (Parent)');
      fd.append('province', formMode === 'school' ? province : 'Not specified');
      fd.append('estimated_pack_qty', formMode === 'school' ? qty : 'See Selected Packs');
      fd.append('selected_packs', cartPlain);
      fd.append('estimated_subtotal_zar', subtotalStr);
      fd.append('message', notes || 'No additional notes');

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending request...';
      }

      let delivered = false;
      let serverMsg = '';
      try {
        const resp = await fetch('https://api.web3forms.com/submit', {
          method: 'POST',
          headers: { 'Accept': 'application/json' },
          body: fd
        });
        const data = await resp.json();
        serverMsg = (data && data.message) ? String(data.message) : '';
        if (resp.ok && data && data.success) {
          delivered = true;
        }
      } catch (err) {
        delivered = false;
        serverMsg = err && err.message ? err.message : 'Network error';
      }

      const box = document.getElementById('main-form-success');
      const heading = document.getElementById('form-status-heading');
      const pre = document.getElementById('quote-summary-pre');
      const mailLink = document.getElementById('mailto-quote-link');

      if (heading) {
        heading.textContent = delivered
          ? '✓ Enkosi, ' + name + '! Your request (' + ref + ') was sent to Mzansi Bright Minds.'
          : '⚠ Web3Forms could not send automatically (' + (serverMsg || 'offline') + '). Reference ' + ref + ' is ready — click "Open in Email App" or copy below.';
      }
      if (pre) pre.textContent = lastQuoteText;
      if (mailLink) {
        mailLink.href = 'mailto:orders@mzansibrightminds.co.za?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(lastQuoteText);
      }
      if (box) box.classList.remove('is-hidden');

      if (delivered) {
        orderForm.reset();
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLabel;
      }
    });
  }

  window.copyQuoteSummary = function () {
    if (!lastQuoteText) return;
    const btn = document.getElementById('copy-quote-btn');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lastQuoteText).then(function () {
        if (btn) {
          btn.textContent = '✓ Copied for WhatsApp / Email';
          setTimeout(function () { btn.textContent = 'Copy Quote Summary'; }, 2400);
        }
      });
    }
  };

  // FAQ Accordion
  document.querySelectorAll('.faq-trigger').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const item = btn.closest('.faq-item');
      const content = item.querySelector('.faq-content');
      const icon = item.querySelector('.faq-icon');
      const hidden = content.classList.toggle('is-hidden');
      icon.textContent = hidden ? '+' : '−';
      btn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    });
  });

  // --------------------------------------------------------------------------
  // 7. INITIALIZE
  // --------------------------------------------------------------------------
  setBoxSide('front');
  renderPeek('page_03');
  renderCaps('all');
  setFormMode('parent');
  renderCart();
  updateEstimator();

  const initialHash = window.location.hash.replace('#', '');
  switchTab(validTabs.includes(initialHash) ? initialHash : 'home', false);
})();
