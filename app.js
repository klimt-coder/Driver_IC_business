// ============================================================================
// 顯示驅動 IC (DDIC) 全球上下游產業鏈互動引擎
// 負責：五層節點渲染、SVG 貝茲曲線繪製與精準供應鏈追蹤、游標跟隨解說卡、
//       點擊鎖定抽屜、搜尋與場景篩選、競爭矩陣與集團圖譜互動
// ============================================================================

(function () {
  const { layers, nodes, edges, equityAlliances, directPartnerships, matrixScores, scenarios } = DDIC_DATA;

  // 快速索引表
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const layerMap = new Map(layers.map((l) => [l.id, l]));

  // 為每個節點建立「集團標章」文字（只標註重要集團歸屬）
  const equityBadgeMap = {
    vis: "台積電轉投資",
    tsmc: "台積電體系",
    nexchip: "合肥 × 力積電授權",
    cansemi: "廣州大灣區 12吋基地",
    hhgrace: "華虹集團 (上海/無錫)",
    hejian: "聯電蘇州 8吋子公司",
    psmc: "力積電 (晶合授權方)",
    umc: "聯電體系 (控和艦)",
    novatek: "源自聯電體系",
    raydium: "友達集團子公司",
    auo: "明基友達 (控瑞鼎)",
    fitipower: "鴻海體系 (控天德鈺)",
    jadard: "天鈺大陸子公司",
    innolux: "鴻海泛集團 / CarUX",
    sitronix: "矽創母公司 (控力領)",
    forcelead: "矽創車用子公司",
    eswin: "BOE 創辦人王東升",
    newvision: "京東方參股",
    chipone: "京東方/華星生態",
    boe: "扶持本土 IC 生態",
    chipbond: "全球龍頭 (控頎中)",
    chipmos: "台系雙雄 (控宏茂)",
    ytec: "測試代工 × 自製機台",
    chipmore: "頎邦持股 · 陸股龍頭",
    unionsemi: "合肥 12吋金凸塊強權",
    jmc_cof: "長華集團 · 稀缺捲帶"
  };

  // 應用程式狀態
  const state = {
    activeView: "graph",
    activeScenario: "all",
    regionFilter: "ALL",
    matrixRegion: "ALL",
    hoverOnlyLines: false,
    showEquity: true,
    hoveredNodeId: null,
    hoveredEdgeIdx: null,
    pinnedNodeId: null,
    searchQuery: ""
  };

  // DOM 參照
  const elColumnsGrid = document.getElementById("columns-grid");
  const elGraphStage = document.getElementById("graph-stage");
  const elSvg = document.getElementById("graph-svg");
  const elSvgBase = document.getElementById("svg-edges-base");
  const elSvgActive = document.getElementById("svg-edges-active");
  const elSvgHit = document.getElementById("svg-edges-hit");
  const elTooltip = document.getElementById("floating-tooltip");
  const elStatusBanner = document.getElementById("status-banner");
  const elStatusText = document.getElementById("status-text");
  const elBtnUnlock = document.getElementById("btn-unlock");
  const elDrawer = document.getElementById("detail-drawer");
  const elDrawerTitleWrap = document.getElementById("drawer-title-wrap");
  const elDrawerBody = document.getElementById("drawer-body");
  const elSearchInput = document.getElementById("search-input");
  const elSearchClear = document.getElementById("search-clear");

  const cardElements = new Map(); // nodeId -> HTMLElement
  let edgePathsMeta = [];         // 儲存目前渲染之每條連線的座標與索引

  // ==========================================================================
  // 1. 工具函式
  // ==========================================================================
  function getNodeColor(node) {
    if (node.layer === "ddic") {
      if (node.region === "TW") return "#38bdf8";
      if (node.region === "CN") return "#fb7185";
      if (node.region === "KR") return "#c084fc";
    }
    return layerMap.get(node.layer)?.color || "#38bdf8";
  }

  function getNodeGlow(node) {
    if (node.layer === "ddic") {
      if (node.region === "TW") return "rgba(56, 189, 248, 0.42)";
      if (node.region === "CN") return "rgba(251, 113, 133, 0.42)";
      if (node.region === "KR") return "rgba(192, 132, 252, 0.42)";
    }
    return layerMap.get(node.layer)?.glow || "rgba(56, 189, 248, 0.35)";
  }

  function strengthLabel(str) {
    if (str === "core") return { text: "核心主力合作", color: "#38bdf8" };
    if (str === "major") return { text: "重要合作關係", color: "#10b981" };
    return { text: "利基 / 延伸切入", color: "#f59e0b" };
  }

  function getDirectPartnershipText(idA, idB) {
    return directPartnerships[`${idA}__${idB}`] || directPartnerships[`${idB}__${idA}`] || null;
  }

  // 計算當「某個節點」被 hover 或 pin 時，應該亮起的精準六層上下游節點集合 & 連線索引集合
  // 六層架構：fab → ddic → osat → tech → panel → market
  function computeTraceForNode(targetId) {
    const target = nodeMap.get(targetId);
    if (!target) return { nodeIds: new Set(), edgeIndices: new Set(), directPartners: new Set() };

    const activeNodes = new Set([targetId]);
    const activeEdges = new Set();
    const directPartners = new Set();
    const visibleNodes = getVisibleNodeIdSet();

    if (target.layer === "ddic") {
      const fabs = new Set(target.directFabs || []);
      const osats = new Set(target.directOsats || []);
      const techs = new Set(target.directTechs || []);
      const panels = new Set(target.directPanels || []);
      const markets = new Set(target.directMarkets || []);

      fabs.forEach((id) => visibleNodes.has(id) && activeNodes.add(id));
      osats.forEach((id) => visibleNodes.has(id) && activeNodes.add(id));
      techs.forEach((id) => visibleNodes.has(id) && activeNodes.add(id));
      panels.forEach((id) => {
        if (visibleNodes.has(id)) {
          activeNodes.add(id);
          directPartners.add(id);
        }
      });
      markets.forEach((id) => visibleNodes.has(id) && activeNodes.add(id));

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (e.to === targetId && fabs.has(e.from)) activeEdges.add(idx);
        else if (e.from === targetId && osats.has(e.to)) activeEdges.add(idx);
        else if (osats.has(e.from) && techs.has(e.to)) activeEdges.add(idx);
        else if (techs.has(e.from) && panels.has(e.to)) activeEdges.add(idx);
        else if (panels.has(e.from) && markets.has(e.to)) activeEdges.add(idx);
      });
    } else if (target.layer === "fab") {
      const ddicSet = new Set();
      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (e.from === targetId) {
          ddicSet.add(e.to);
          activeNodes.add(e.to);
          activeEdges.add(idx);
        }
      });
      const osatSet = new Set();
      const techSet = new Set();
      const panelSet = new Set();
      const mktSet = new Set();
      ddicSet.forEach((dId) => {
        const d = nodeMap.get(dId);
        (d?.directOsats || []).forEach((o) => visibleNodes.has(o) && osatSet.add(o));
        (d?.directTechs || []).forEach((t) => visibleNodes.has(t) && techSet.add(t));
        (d?.directPanels || []).forEach((p) => visibleNodes.has(p) && panelSet.add(p));
        (d?.directMarkets || []).forEach((m) => visibleNodes.has(m) && mktSet.add(m));
      });
      osatSet.forEach((id) => activeNodes.add(id));
      techSet.forEach((id) => activeNodes.add(id));
      panelSet.forEach((id) => activeNodes.add(id));
      mktSet.forEach((id) => activeNodes.add(id));

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (ddicSet.has(e.from) && osatSet.has(e.to)) activeEdges.add(idx);
        else if (osatSet.has(e.from) && techSet.has(e.to)) activeEdges.add(idx);
        else if (techSet.has(e.from) && panelSet.has(e.to)) activeEdges.add(idx);
        else if (panelSet.has(e.from) && mktSet.has(e.to)) activeEdges.add(idx);
      });
    } else if (target.layer === "osat") {
      // OSAT -> 左側直接合作 DDIC & 其 Fab；右側支援的 Tech -> 對應 Panel -> Market
      const ddicSet = new Set();
      const fabSet = new Set();
      const techSet = new Set();
      const panelSet = new Set();
      const mktSet = new Set();

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (e.to === targetId) {
          ddicSet.add(e.from);
          activeNodes.add(e.from);
          activeEdges.add(idx);
          const d = nodeMap.get(e.from);
          (d?.directFabs || []).forEach((f) => visibleNodes.has(f) && fabSet.add(f));
          (d?.directPanels || []).forEach((p) => visibleNodes.has(p) && panelSet.add(p));
          (d?.directMarkets || []).forEach((m) => visibleNodes.has(m) && mktSet.add(m));
        } else if (e.from === targetId) {
          techSet.add(e.to);
          activeNodes.add(e.to);
          activeEdges.add(idx);
        }
      });

      fabSet.forEach((id) => activeNodes.add(id));
      panelSet.forEach((id) => activeNodes.add(id));
      mktSet.forEach((id) => activeNodes.add(id));

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (fabSet.has(e.from) && ddicSet.has(e.to)) activeEdges.add(idx);
        else if (techSet.has(e.from) && panelSet.has(e.to)) activeEdges.add(idx);
        else if (panelSet.has(e.from) && mktSet.has(e.to)) activeEdges.add(idx);
      });
    } else if (target.layer === "tech") {
      // Tech -> 支援此技術的 DDIC -> 其 Fab & OSAT；右側 -> 此技術的 Panel -> 其 Market
      const ddicSet = new Set();
      const fabSet = new Set();
      const osatSet = new Set();
      const panelSet = new Set();
      const mktSet = new Set();

      nodes.forEach((n) => {
        if (n.layer === "ddic" && visibleNodes.has(n.id) && (n.directTechs || []).includes(targetId)) {
          ddicSet.add(n.id);
          activeNodes.add(n.id);
          (n.directFabs || []).forEach((f) => visibleNodes.has(f) && fabSet.add(f));
          (n.directOsats || []).forEach((o) => visibleNodes.has(o) && osatSet.add(o));
        }
      });

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (e.to === targetId && osatSet.has(e.from)) {
          activeNodes.add(e.from);
          activeEdges.add(idx);
        } else if (e.from === targetId) {
          panelSet.add(e.to);
          activeNodes.add(e.to);
          activeEdges.add(idx);
        }
      });

      fabSet.forEach((f) => activeNodes.add(f));
      osatSet.forEach((o) => activeNodes.add(o));

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (fabSet.has(e.from) && ddicSet.has(e.to)) activeEdges.add(idx);
        else if (ddicSet.has(e.from) && osatSet.has(e.to)) activeEdges.add(idx);
        else if (panelSet.has(e.from)) {
          mktSet.add(e.to);
          activeNodes.add(e.to);
          activeEdges.add(idx);
        }
      });
    } else if (target.layer === "panel") {
      // Panel -> 真實合作 DDIC -> 其 Fab / OSAT / Tech；右側 -> 此 Panel 的 Market
      const ddicSet = new Set();
      const fabSet = new Set();
      const osatSet = new Set();
      const techSet = new Set();
      const mktSet = new Set();

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (e.to === targetId) {
          techSet.add(e.from);
          activeNodes.add(e.from);
          activeEdges.add(idx);
        } else if (e.from === targetId) {
          mktSet.add(e.to);
          activeNodes.add(e.to);
          activeEdges.add(idx);
        }
      });

      nodes.forEach((n) => {
        if (n.layer === "ddic" && visibleNodes.has(n.id) && (n.directPanels || []).includes(targetId)) {
          ddicSet.add(n.id);
          activeNodes.add(n.id);
          directPartners.add(n.id);
          (n.directFabs || []).forEach((f) => visibleNodes.has(f) && fabSet.add(f));
          (n.directOsats || []).forEach((o) => visibleNodes.has(o) && osatSet.add(o));
        }
      });
      fabSet.forEach((f) => activeNodes.add(f));
      osatSet.forEach((o) => activeNodes.add(o));

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (fabSet.has(e.from) && ddicSet.has(e.to)) activeEdges.add(idx);
        else if (ddicSet.has(e.from) && osatSet.has(e.to)) activeEdges.add(idx);
        else if (osatSet.has(e.from) && techSet.has(e.to)) activeEdges.add(idx);
      });
    } else if (target.layer === "market") {
      const panelSet = new Set();
      const ddicSet = new Set();
      const osatSet = new Set();
      const techSet = new Set();
      const fabSet = new Set();

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (e.to === targetId) {
          panelSet.add(e.from);
          activeNodes.add(e.from);
          activeEdges.add(idx);
        }
      });

      nodes.forEach((n) => {
        if (n.layer === "ddic" && visibleNodes.has(n.id) && (n.directMarkets || []).includes(targetId)) {
          ddicSet.add(n.id);
          activeNodes.add(n.id);
          (n.directFabs || []).forEach((f) => visibleNodes.has(f) && fabSet.add(f));
          (n.directOsats || []).forEach((o) => visibleNodes.has(o) && osatSet.add(o));
          (n.directTechs || []).forEach((t) => visibleNodes.has(t) && techSet.add(t));
        }
      });

      fabSet.forEach((f) => activeNodes.add(f));
      osatSet.forEach((o) => activeNodes.add(o));
      techSet.forEach((t) => activeNodes.add(t));

      edges.forEach((e, idx) => {
        if (!visibleNodes.has(e.from) || !visibleNodes.has(e.to)) return;
        if (fabSet.has(e.from) && ddicSet.has(e.to)) activeEdges.add(idx);
        else if (ddicSet.has(e.from) && osatSet.has(e.to)) activeEdges.add(idx);
        else if (osatSet.has(e.from) && techSet.has(e.to)) activeEdges.add(idx);
        else if (techSet.has(e.from) && panelSet.has(e.to)) activeEdges.add(idx);
      });
    }

    return { nodeIds: activeNodes, edgeIndices: activeEdges, directPartners };
  }

  // 依據目前陣營篩選與搜尋結果，回傳應該顯示的節點集合
  function getVisibleNodeIdSet() {
    const set = new Set();
    nodes.forEach((n) => {
      if (n.layer === "ddic" && state.regionFilter !== "ALL" && n.region !== state.regionFilter) {
        return;
      }
      set.add(n.id);
    });
    return set;
  }

  // ==========================================================================
  // 2. 渲染控制列（熱門場景按鈕）
  // ==========================================================================
  function renderScenarioPills() {
    const wrap = document.getElementById("scenario-pills");
    wrap.innerHTML = scenarios
      .map(
        (s) =>
          `<button class="pill ${s.id === state.activeScenario ? "active" : ""}" data-scenario="${s.id}" title="${s.desc}">${s.label}</button>`
      )
      .join("");

    wrap.querySelectorAll(".pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeScenario = btn.dataset.scenario;
        state.pinnedNodeId = null;
        closeDrawer();
        wrap.querySelectorAll(".pill").forEach((b) => b.classList.toggle("active", b === btn));
        applyVisualState();
      });
    });
  }

  // ==========================================================================
  // 3. 渲染五層上下游欄位與節點卡片
  // ==========================================================================
  function renderGraphColumns() {
    elColumnsGrid.innerHTML = "";
    cardElements.clear();

    const visibleSet = getVisibleNodeIdSet();

    layers.forEach((layer) => {
      const col = document.createElement("div");
      col.className = "layer-col";
      col.dataset.layer = layer.id;

      const colNodes = nodes.filter((n) => n.layer === layer.id && visibleSet.has(n.id));

      // 欄位標題卡（滑鼠移過也會跳出該層級的產業定位解說）
      const header = document.createElement("div");
      header.className = "layer-header";
      header.style.setProperty("--layer-color", layer.color);
      header.innerHTML = `
        <div class="layer-header-top">
          <span class="layer-step">STAGE 0${layer.index + 1}</span>
          <span class="layer-count">${colNodes.length} 項</span>
        </div>
        <div class="layer-title">${layer.title}</div>
        <div class="layer-sub">${layer.subtitle}</div>
      `;
      header.addEventListener("mouseenter", (e) => showLayerTooltip(layer, e));
      header.addEventListener("mousemove", positionTooltip);
      header.addEventListener("mouseleave", hideTooltip);
      col.appendChild(header);

      // 若是 DDIC 欄位，依地區加上優雅分隔標頭
      let lastRegion = null;
      colNodes.forEach((node) => {
        if (layer.id === "ddic" && node.region !== lastRegion) {
          lastRegion = node.region;
          const div = document.createElement("div");
          div.className = `group-divider ${node.region.toLowerCase()}`;
          div.textContent =
            node.region === "TW"
              ? "台灣驅動 IC 陣營 (TW)"
              : node.region === "CN"
              ? "中國大陸崛起陣營 (CN)"
              : "韓系高階對照 (KR)";
          col.appendChild(div);
        }

        const card = createNodeCard(node, layer);
        cardElements.set(node.id, card);
        col.appendChild(card);
      });

      elColumnsGrid.appendChild(col);
    });

    // 等待瀏覽器完成排版後繪製 SVG 曲線
    requestAnimationFrame(() => {
      drawAllEdges();
      applyVisualState();
    });
  }

  function createNodeCard(node, layer) {
    const accent = getNodeColor(node);
    const glow = getNodeGlow(node);
    const card = document.createElement("div");
    card.className = "node-card";
    card.dataset.nodeId = node.id;
    card.style.setProperty("--node-accent", accent);
    card.style.setProperty("--node-glow", glow);

    const regionTagHtml =
      node.region === "TW" || node.region === "CN" || node.region === "KR"
        ? `<span class="region-tag ${node.region}">${node.region}</span>`
        : "";

    const eqText = equityBadgeMap[node.id];
    const eqHtml = eqText ? `<div class="equity-chip">◈ ${eqText}</div>` : "";

    const leftDot = layer.index > 0 ? `<span class="port-dot left"></span>` : "";
    const rightDot = layer.index < layers.length - 1 ? `<span class="port-dot right"></span>` : "";

    card.innerHTML = `
      ${leftDot}${rightDot}
      <div class="node-top">
        <span class="node-name">${node.name}</span>
        <span class="node-en">${node.en}</span>
      </div>
      <div class="node-meta">
        ${regionTagHtml}
        <span class="node-tag">${node.shortTag}</span>
      </div>
      ${eqHtml}
    `;

    card.addEventListener("mouseenter", (e) => {
      state.hoveredNodeId = node.id;
      state.hoveredEdgeIdx = null;
      applyVisualState();
      showNodeTooltip(node, e);
    });

    card.addEventListener("mousemove", positionTooltip);

    card.addEventListener("mouseleave", () => {
      state.hoveredNodeId = null;
      hideTooltip();
      applyVisualState();
    });

    card.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.pinnedNodeId === node.id) {
        state.pinnedNodeId = null;
        closeDrawer();
      } else {
        state.pinnedNodeId = node.id;
        openDrawer(node);
      }
      applyVisualState();
    });

    return card;
  }

  // ==========================================================================
  // 4. SVG 貝茲曲線繪製引擎（含直接懸停連線互動層）
  // ==========================================================================
  function getCurvePathD(fromEl, toEl, stageRect) {
    const r1 = fromEl.getBoundingClientRect();
    const r2 = toEl.getBoundingClientRect();

    const x1 = r1.right - stageRect.left;
    const y1 = r1.top + r1.height / 2 - stageRect.top;
    const x2 = r2.left - stageRect.left;
    const y2 = r2.top + r2.height / 2 - stageRect.top;

    const dx = Math.max(32, (x2 - x1) * 0.48);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  function drawAllEdges() {
    const stageRect = elGraphStage.getBoundingClientRect();
    elSvg.setAttribute("width", stageRect.width);
    elSvg.setAttribute("height", stageRect.height);

    elSvgBase.innerHTML = "";
    elSvgActive.innerHTML = "";
    elSvgHit.innerHTML = "";
    edgePathsMeta = [];

    const ns = "http://www.w3.org/2000/svg";
    const fragBase = document.createDocumentFragment();
    const fragHit = document.createDocumentFragment();

    edges.forEach((edge, idx) => {
      const fromEl = cardElements.get(edge.from);
      const toEl = cardElements.get(edge.to);
      if (!fromEl || !toEl) return;

      const d = getCurvePathD(fromEl, toEl, stageRect);
      const strokeW = edge.strength === "core" ? 2.1 : edge.strength === "major" ? 1.45 : 1.15;

      // 基礎靜態曲線
      const pathBase = document.createElementNS(ns, "path");
      pathBase.setAttribute("d", d);
      pathBase.setAttribute("class", "edge-base");
      pathBase.setAttribute("stroke-width", strokeW);
      if (edge.strength === "niche") pathBase.setAttribute("stroke-dasharray", "4 4");
      pathBase.dataset.edgeIdx = idx;
      fragBase.appendChild(pathBase);

      // 透明寬感應區曲線（讓游標放在兩欄空隙的連線上時能輕鬆觸發互動解說！）
      const pathHit = document.createElementNS(ns, "path");
      pathHit.setAttribute("d", d);
      pathHit.setAttribute("class", "edge-hit");
      pathHit.dataset.edgeIdx = idx;

      pathHit.addEventListener("mouseenter", (e) => {
        state.hoveredEdgeIdx = idx;
        applyVisualState();
        showEdgeTooltip(edge, e);
      });
      pathHit.addEventListener("mousemove", positionTooltip);
      pathHit.addEventListener("mouseleave", () => {
        state.hoveredEdgeIdx = null;
        hideTooltip();
        applyVisualState();
      });
      pathHit.addEventListener("click", (e) => {
        e.stopPropagation();
        // 點擊連線鎖定起點節點並打開抽屜
        const fromNode = nodeMap.get(edge.from);
        if (fromNode) {
          state.pinnedNodeId = fromNode.id;
          openDrawer(fromNode);
          applyVisualState();
        }
      });

      fragHit.appendChild(pathHit);
      edgePathsMeta.push({ idx, edge, d, strokeW });
    });

    elSvgBase.appendChild(fragBase);
    elSvgHit.appendChild(fragHit);
  }

  // 繪製高亮與流動動畫曲線
  function renderActiveSvgEdges(activeEdgeIndices, primaryColorOverride = null) {
    elSvgActive.innerHTML = "";
    if (!activeEdgeIndices || activeEdgeIndices.size === 0) return;

    const ns = "http://www.w3.org/2000/svg";
    const frag = document.createDocumentFragment();

    edgePathsMeta.forEach(({ idx, edge, d }) => {
      if (!activeEdgeIndices.has(idx)) return;
      const fromNode = nodeMap.get(edge.from);
      const color = primaryColorOverride || getNodeColor(fromNode);
      const w = edge.strength === "core" ? 3.1 : edge.strength === "major" ? 2.2 : 1.7;

      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      p.setAttribute("class", "edge-active");
      p.setAttribute("stroke", color);
      p.setAttribute("stroke-width", w);
      p.setAttribute("stroke-opacity", edge.strength === "niche" ? "0.75" : "0.95");
      if (edge.strength === "niche") p.setAttribute("stroke-dasharray", "6 4");
      frag.appendChild(p);

      // 方向流動虛線（核心主力與單線懸停加上流動光點）
      if (edge.strength === "core" || activeEdgeIndices.size <= 14) {
        const flow = document.createElementNS(ns, "path");
        flow.setAttribute("d", d);
        flow.setAttribute("class", "edge-flow");
        frag.appendChild(flow);
      }
    });

    elSvgActive.appendChild(frag);
  }

  // ==========================================================================
  // 5. 統一視覺狀態協調器（支援：單線懸停 / 節點懸停 / 點擊鎖定 / 場景聚焦 / 搜尋）
  // ==========================================================================
  function applyVisualState() {
    elGraphStage.classList.toggle("hover-only", state.hoverOnlyLines);
    elGraphStage.classList.toggle("hide-equity", !state.showEquity);

    // 重置卡片樣式
    cardElements.forEach((el) => {
      el.classList.remove("dimmed", "connected", "primary-focus", "pinned", "partner-highlight");
    });

    // 決定目前最高優先權的聚焦來源：
    // 1. 游標正懸停在「某條連線」上
    if (state.hoveredEdgeIdx !== null) {
      const edge = edges[state.hoveredEdgeIdx];
      elGraphStage.classList.add("has-focus");
      cardElements.forEach((el, id) => {
        if (id === edge.from || id === edge.to) {
          el.classList.add("primary-focus");
        } else {
          el.classList.add("dimmed");
        }
      });
      renderActiveSvgEdges(new Set([state.hoveredEdgeIdx]), "#38bdf8");
      updateStatusBanner();
      return;
    }

    // 2. 節點鎖定 或 節點懸停
    // 若已鎖定某節點，游標再移到其「亮起夥伴」時，仍保持鎖定鏈路完整，只強調游標下的卡片與 tooltip 合作框！
    const focusNodeId = state.pinnedNodeId || state.hoveredNodeId;

    if (focusNodeId) {
      const trace = computeTraceForNode(focusNodeId);
      elGraphStage.classList.add("has-focus");

      cardElements.forEach((el, id) => {
        if (id === focusNodeId) {
          el.classList.add("primary-focus");
          if (state.pinnedNodeId === id) el.classList.add("pinned");
        } else if (trace.nodeIds.has(id)) {
          el.classList.add("connected");
          if (trace.directPartners.has(id)) el.classList.add("partner-highlight");
        } else {
          el.classList.add("dimmed");
        }
      });

      // 若已鎖定 A，且游標懸停在另一個不在鏈內的節點 B，稍微恢復 B 的亮度方便閱讀
      if (state.pinnedNodeId && state.hoveredNodeId && state.hoveredNodeId !== state.pinnedNodeId) {
        const hoverEl = cardElements.get(state.hoveredNodeId);
        if (hoverEl) {
          hoverEl.classList.remove("dimmed");
          hoverEl.classList.add("connected");
        }
      }

      renderActiveSvgEdges(trace.edgeIndices);
      updateStatusBanner();
      return;
    }

    // 3. 搜尋關鍵字高亮
    if (state.searchQuery.trim().length > 0) {
      const q = state.searchQuery.trim().toLowerCase();
      const matchedIds = new Set();
      nodes.forEach((n) => {
        const hay = `${n.name} ${n.en} ${n.ticker} ${n.shortTag} ${n.summary} ${n.badge} ${n.group}`.toLowerCase();
        if (hay.includes(q) && cardElements.has(n.id)) matchedIds.add(n.id);
      });

      if (matchedIds.size === 1) {
        const singleId = [...matchedIds][0];
        const trace = computeTraceForNode(singleId);
        elGraphStage.classList.add("has-focus");
        cardElements.forEach((el, id) => {
          if (id === singleId) el.classList.add("primary-focus");
          else if (trace.nodeIds.has(id)) el.classList.add("connected");
          else el.classList.add("dimmed");
        });
        renderActiveSvgEdges(trace.edgeIndices);
      } else if (matchedIds.size > 1) {
        elGraphStage.classList.add("has-focus");
        const activeEdges = new Set();
        edges.forEach((e, idx) => {
          if (matchedIds.has(e.from) && matchedIds.has(e.to)) activeEdges.add(idx);
        });
        cardElements.forEach((el, id) => {
          if (matchedIds.has(id)) el.classList.add("primary-focus");
          else el.classList.add("dimmed");
        });
        renderActiveSvgEdges(activeEdges);
      } else {
        elGraphStage.classList.remove("has-focus");
        renderActiveSvgEdges(null);
      }
      updateStatusBanner(matchedIds.size);
      return;
    }

    // 4. 熱門場景一鍵聚焦
    if (state.activeScenario !== "all") {
      const sc = scenarios.find((s) => s.id === state.activeScenario);
      if (sc && sc.focusNodes) {
        const focusSet = new Set(sc.focusNodes);
        const activeEdges = new Set();
        edges.forEach((e, idx) => {
          if (focusSet.has(e.from) && focusSet.has(e.to)) {
            activeEdges.add(idx);
          }
        });
        elGraphStage.classList.add("has-focus");
        cardElements.forEach((el, id) => {
          if (focusSet.has(id)) el.classList.add("connected");
          else el.classList.add("dimmed");
        });
        renderActiveSvgEdges(activeEdges);
        updateStatusBanner();
        return;
      }
    }

    // 5. 預設全景待命狀態
    elGraphStage.classList.remove("has-focus");
    renderActiveSvgEdges(null);
    updateStatusBanner();
  }

  function updateStatusBanner(searchCount = null) {
    if (state.pinnedNodeId) {
      const n = nodeMap.get(state.pinnedNodeId);
      elStatusBanner.classList.add("locked");
      elBtnUnlock.classList.remove("hidden");
      elStatusText.innerHTML = `<strong>已鎖定「${n.name} (${n.en})」完整上下游鏈路</strong> — 移動游標至亮起面板/代工廠卡片可查看直接合作說明，或移至連線上讀取細節。`;
      return;
    }

    elStatusBanner.classList.remove("locked");
    elBtnUnlock.classList.add("hidden");

    if (state.searchQuery.trim().length > 0) {
      elStatusText.innerHTML =
        searchCount === 0
          ? `找不到符合「<strong>${escapeHtml(state.searchQuery)}</strong>」的項目，請嘗試其他關鍵字（如 Himax、VIS、晶合、車載、維修）。`
          : `搜尋「<strong>${escapeHtml(state.searchQuery)}</strong>」找到 <strong>${searchCount}</strong> 個相關節點${searchCount === 1 ? "，已自動展開其完整上下游鏈路" : ""}。`;
      return;
    }

    const sc = scenarios.find((s) => s.id === state.activeScenario);
    if (sc && sc.id !== "all") {
      elStatusText.innerHTML = `<strong>【${sc.label}】</strong> ${sc.desc}`;
      return;
    }

    elStatusText.textContent =
      "游標移至任一「公司 / 技術 / 市場」卡片可即時追蹤完整上下游路徑；移至兩欄之間的「連線」可查看商業與製程合作解說；點擊卡片可鎖定並展開右側深度報告。";
  }

  // ==========================================================================
  // 6. 游標跟隨式浮動說明卡 (Tooltip) 系統
  // ==========================================================================
  function showNodeTooltip(node, evt) {
    const accent = getNodeColor(node);
    const layer = layerMap.get(node.layer);
    elTooltip.style.setProperty("--tt-accent", accent);

    // 若已鎖定另一個節點，檢查兩者是否有直接合作解說！
    let partnerCallout = "";
    if (state.pinnedNodeId && state.pinnedNodeId !== node.id) {
      const pinnedNode = nodeMap.get(state.pinnedNodeId);
      const directText = getDirectPartnershipText(state.pinnedNodeId, node.id);
      if (directText) {
        partnerCallout = `
          <div class="tt-partner-box">
            <strong>🤝 與「${pinnedNode.name}」的直接合作關係：</strong><br/>
            ${directText}
          </div>
        `;
      } else {
        // 檢查是否有直接相鄰連線說明
        const directEdge = edges.find(
          (e) =>
            (e.from === state.pinnedNodeId && e.to === node.id) ||
            (e.to === state.pinnedNodeId && e.from === node.id)
        );
        if (directEdge) {
          partnerCallout = `
            <div class="tt-partner-box">
              <strong>🔗 與「${pinnedNode.name}」的直接鏈路 (${directEdge.label})：</strong><br/>
              ${directEdge.detail}
            </div>
          `;
        }
      }
    }

    const noteHtml = node.note ? `<div class="tt-note">${node.note}</div>` : "";
    const specsHtml = (node.specs || []).map((s) => `<li>${s}</li>`).join("");

    elTooltip.innerHTML = `
      <div class="tt-header">
        <div>
          <div class="tt-title">${node.name} <span style="font-weight:500;font-size:12px;color:var(--text-secondary)">${node.en}</span></div>
          <div class="tt-subtitle">${layer.title} · ${node.ticker} · ${node.group}</div>
        </div>
        <span class="tt-badge">${node.badge}</span>
      </div>
      ${partnerCallout}
      <div class="tt-summary">${node.summary}</div>
      ${noteHtml}
      <ul class="tt-list">${specsHtml}</ul>
      <div class="tt-footer">
        <span>✨ ${node.highlights.slice(0, 44)}${node.highlights.length > 44 ? "…" : ""}</span>
        <span style="white-space:nowrap;color:var(--tt-accent);font-weight:700">點擊鎖定詳情 ▸</span>
      </div>
    `;

    elTooltip.classList.remove("hidden");
    positionTooltip(evt);
  }

  function showEdgeTooltip(edge, evt) {
    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    const str = strengthLabel(edge.strength);
    elTooltip.style.setProperty("--tt-accent", str.color);

    elTooltip.innerHTML = `
      <div class="tt-header">
        <div class="tt-edge-route">
          <span>${fromNode.name}</span>
          <span class="tt-arrow">━━▶</span>
          <span>${toNode.name}</span>
        </div>
        <span class="tt-badge" style="color:${str.color}">${str.text}</span>
      </div>
      <div style="font-size:12.5px;font-weight:700;color:var(--text-primary);margin-bottom:5px;">${edge.label}</div>
      <div class="tt-summary" style="margin-bottom:6px;">${edge.detail}</div>
      <div class="tt-footer">
        <span>${layerMap.get(fromNode.layer).title} → ${layerMap.get(toNode.layer).title}</span>
        <span>點擊鎖定上游節點</span>
      </div>
    `;

    elTooltip.classList.remove("hidden");
    positionTooltip(evt);
  }

  function showLayerTooltip(layer, evt) {
    elTooltip.style.setProperty("--tt-accent", layer.color);
    elTooltip.innerHTML = `
      <div class="tt-header">
        <div>
          <div class="tt-title">STAGE 0${layer.index + 1}：${layer.title}</div>
          <div class="tt-subtitle">${layer.subtitle}</div>
        </div>
        <span class="tt-badge">產業層級說明</span>
      </div>
      <div class="tt-summary" style="margin-bottom:0;">${layer.desc}</div>
    `;
    elTooltip.classList.remove("hidden");
    positionTooltip(evt);
  }

  function showMatrixTooltip(company, colName, colType, score, note, evt) {
    const lvlInfo =
      score === 3
        ? { label: "●●● 核心霸主 / 主力", color: "#10b981" }
        : score === 2
        ? { label: "●●○ 積極布局 / 重要玩家", color: "#38bdf8" }
        : score === 1
        ? { label: "●○○ 特定利基 / 早期切入", color: "#f59e0b" }
        : { label: "— 目前非主要布局", color: "#64748b" };

    elTooltip.style.setProperty("--tt-accent", lvlInfo.color);

    // 嘗試抓取此公司對該技術或市場的相關佐證（封測與面板佈局）
    let specificDetail = "";
    const osatNames = (company.directOsats || []).map((id) => nodeMap.get(id)?.name).filter(Boolean);
    const panelNames = (company.directPanels || []).map((id) => nodeMap.get(id)?.name).filter(Boolean);
    if (score > 0 && (osatNames.length || panelNames.length)) {
      specificDetail = `<div class="tt-partner-box"><strong>📌 主要封測與面板合作網：</strong><br/>封測：${osatNames.join("、") || "—"}<br/>面板：${panelNames.join("、") || "—"}</div>`;
    }

    elTooltip.innerHTML = `
      <div class="tt-header">
        <div>
          <div class="tt-title">${company.name} × ${colName}</div>
          <div class="tt-subtitle">${company.en} (${company.ticker})</div>
        </div>
        <span class="tt-badge" style="color:${lvlInfo.color}">${lvlInfo.label}</span>
      </div>
      ${specificDetail}
      <div class="tt-summary" style="margin-bottom:4px;">${note}</div>
      <div class="tt-footer">
        <span>點擊公司名稱可跳回全景圖追蹤完整供應鏈</span>
      </div>
    `;
    elTooltip.classList.remove("hidden");
    positionTooltip(evt);
  }

  // 智慧視窗邊界防裁切定位
  function positionTooltip(evt) {
    if (elTooltip.classList.contains("hidden")) return;
    const pad = 16;
    const offset = 18;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = elTooltip.getBoundingClientRect();

    let x = evt.clientX + offset;
    let y = evt.clientY + offset;

    if (x + rect.width + pad > vw) {
      x = Math.max(pad, evt.clientX - rect.width - offset);
    }
    if (y + rect.height + pad > vh) {
      y = Math.max(pad, evt.clientY - rect.height - offset);
    }

    elTooltip.style.left = `${x}px`;
    elTooltip.style.top = `${y}px`;
  }

  function hideTooltip() {
    elTooltip.classList.add("hidden");
  }

  // ==========================================================================
  // 7. 右側深度分析抽屜 (Detail Drawer)
  // ==========================================================================
  function openDrawer(node) {
    const accent = getNodeColor(node);
    const layer = layerMap.get(node.layer);

    elDrawerTitleWrap.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:18px;font-weight:800;">${node.name}</span>
        <span style="font-size:12px;color:var(--text-secondary);">${node.en}</span>
      </div>
      <div style="font-size:11.5px;color:var(--text-secondary);margin-top:3px;">
        <span style="color:${accent};font-weight:700;">${layer.title}</span> · ${node.ticker} · ${node.badge}
      </div>
    `;

    // 整理上游與下游清單
    const upIds = new Set();
    const downIds = new Set();

    if (node.layer === "ddic") {
      (node.directFabs || []).forEach((id) => upIds.add(id));
      (node.directOsats || []).forEach((id) => downIds.add(id));
      (node.directTechs || []).forEach((id) => downIds.add(id));
      (node.directPanels || []).forEach((id) => downIds.add(id));
      (node.directMarkets || []).forEach((id) => downIds.add(id));
    } else {
      edges.forEach((e) => {
        if (e.to === node.id) upIds.add(e.from);
        if (e.from === node.id) downIds.add(e.to);
      });
      if (node.layer === "panel") {
        nodes.forEach((n) => {
          if (n.layer === "ddic" && (n.directPanels || []).includes(node.id)) upIds.add(n.id);
        });
      }
      if (node.layer === "market") {
        nodes.forEach((n) => {
          if (n.layer === "ddic" && (n.directMarkets || []).includes(node.id)) upIds.add(n.id);
        });
      }
    }

    // 找出所有與此節點相關的「直接合作深度解說」
    const relatedDirect = [];
    Object.entries(directPartnerships).forEach(([key, text]) => {
      const [a, b] = key.split("__");
      if (a === node.id || b === node.id) {
        const other = nodeMap.get(a === node.id ? b : a);
        if (other) relatedDirect.push({ other, text });
      }
    });

    // 找出相關上游/下游邊的解說
    const relatedEdges = edges.filter((e) => e.from === node.id || e.to === node.id);

    const renderChips = (idSet) => {
      if (idSet.size === 0) return `<span style="color:var(--text-muted);font-size:12px;">無</span>`;
      return [...idSet]
        .map((id) => {
          const n = nodeMap.get(id);
          if (!n) return "";
          return `<button class="jump-chip" data-jump="${n.id}"><span class="dot" style="background:${getNodeColor(n)}"></span>${n.name}</button>`;
        })
        .join("");
    };

    const directHtml =
      relatedDirect.length > 0
        ? `
      <div class="drawer-sec">
        <h4>🤝 重點跨層直接合作解析 (${relatedDirect.length})</h4>
        ${relatedDirect
          .map(
            (item) => `
          <div class="partner-detail-item">
            <strong>${node.name} ⇄ ${item.other.name} (${item.other.en})</strong>
            <span>${item.text}</span>
          </div>`
          )
          .join("")}
      </div>`
        : "";

    const edgeHtml =
      relatedEdges.length > 0
        ? `
      <div class="drawer-sec">
        <h4>🔗 相鄰供應鏈合作明細 (${relatedEdges.length})</h4>
        ${relatedEdges
          .slice(0, 12)
          .map((e) => {
            const other = nodeMap.get(e.from === node.id ? e.to : e.from);
            const dir = e.from === node.id ? `➔ ${other.name}` : `◀ ${other.name}`;
            return `
            <div class="partner-detail-item">
              <strong>${dir} · ${e.label}</strong>
              <span>${e.detail}</span>
            </div>`;
          })
          .join("")}
      </div>`
        : "";

    elDrawerBody.innerHTML = `
      <div class="drawer-sec">
        <h4>📌 核心產業定位</h4>
        <p style="font-size:12.5px;line-height:1.6;margin-bottom:8px;">${node.summary}</p>
        ${node.note ? `<div class="tt-note">${node.note}</div>` : ""}
        <div class="tt-partner-box" style="margin-top:8px;">
          <strong>💡 戰略亮點：</strong>${node.highlights}
        </div>
      </div>

      <div class="drawer-sec">
        <h4>🏛 集團歸屬與核心規格</h4>
        <div style="font-size:12px;color:var(--text-primary);margin-bottom:6px;"><strong>所屬體系：</strong>${node.group}</div>
        <ul class="tt-list">${(node.specs || []).map((s) => `<li>${s}</li>`).join("")}</ul>
      </div>

      <div class="drawer-sec">
        <h4>⬆ 上游供給 / 合作來源 (點擊跳轉)</h4>
        <div class="chip-wrap">${renderChips(upIds)}</div>
      </div>

      <div class="drawer-sec">
        <h4>⬇ 下游技術 / 客戶 / 應用市場 (點擊跳轉)</h4>
        <div class="chip-wrap">${renderChips(downIds)}</div>
      </div>

      ${directHtml}
      ${edgeHtml}
    `;

    elDrawerBody.querySelectorAll(".jump-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.jump;
        const target = nodeMap.get(targetId);
        if (!target) return;
        // 如果被區域篩選隱藏，切回全部
        if (target.layer === "ddic" && state.regionFilter !== "ALL" && target.region !== state.regionFilter) {
          state.regionFilter = "ALL";
          syncRegionPills();
          renderGraphColumns();
        }
        state.pinnedNodeId = target.id;
        openDrawer(target);
        applyVisualState();
        const cardEl = cardElements.get(target.id);
        if (cardEl) cardEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      });
    });

    elDrawer.classList.add("open");
    elDrawer.setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    elDrawer.classList.remove("open");
    elDrawer.setAttribute("aria-hidden", "true");
  }

  // ==========================================================================
  // 8. 視圖二：技術 × 市場 競爭矩陣
  // ==========================================================================
  function renderMatrixTable() {
    const table = document.getElementById("matrix-table");
    const techCols = [
      { id: "asi", label: "a-Si 非晶矽" },
      { id: "ltps", label: "LTPS/LTPO" },
      { id: "igzo", label: "IGZO/Oxide" },
      { id: "oled", label: "AMOLED" },
      { id: "eink", label: "E-Ink 電子紙" }
    ];
    const mktCols = [
      { id: "auto", label: "車載顯示" },
      { id: "consumer", label: "消費電子" },
      { id: "repair", label: "售後維修" },
      { id: "industrial", label: "工控醫療" },
      { id: "epaper", label: "電子紙/ESL" }
    ];

    const ddics = nodes.filter(
      (n) => n.layer === "ddic" && (state.matrixRegion === "ALL" || n.region === state.matrixRegion)
    );

    const scoreBadge = (v) => {
      if (v === 3) return `<span class="score-pill score-3">●●● 主力</span>`;
      if (v === 2) return `<span class="score-pill score-2">●●○ 積極</span>`;
      if (v === 1) return `<span class="score-pill score-1">●○○ 利基</span>`;
      return `<span class="score-pill score-0">—</span>`;
    };

    table.innerHTML = `
      <thead>
        <tr class="super-header">
          <th class="col-company" rowspan="2">驅動 IC 設計公司 (點擊看供應鏈)</th>
          <th colspan="5" class="group-sep" style="color:#c084fc;">顯示背板與驅動技術 (Display Tech)</th>
          <th colspan="5" class="group-sep" style="color:#fb7185;">終端應用市場 (End Markets)</th>
          <th rowspan="2" style="text-align:left;padding-left:12px;">核心競爭優勢一句評</th>
        </tr>
        <tr class="sub-header">
          ${techCols.map((c, i) => `<th class="${i === techCols.length - 1 ? "group-sep" : ""}">${c.label}</th>`).join("")}
          ${mktCols.map((c, i) => `<th class="${i === mktCols.length - 1 ? "group-sep" : ""}">${c.label}</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${ddics
          .map((c) => {
            const row = matrixScores[c.id];
            if (!row) return "";
            return `
            <tr data-company="${c.id}">
              <td class="col-company">
                <button class="company-cell-btn" data-goto="${c.id}">
                  <span class="c-name">${c.name} <span style="font-weight:500;font-size:11px;color:var(--text-secondary)">${c.en}</span></span>
                  <span class="c-sub"><span class="region-tag ${c.region}">${c.region}</span> ${c.ticker} · ${c.badge}</span>
                </button>
              </td>
              ${techCols
                .map(
                  (col, i) =>
                    `<td class="score-cell ${i === techCols.length - 1 ? "group-sep" : ""}" data-cid="${c.id}" data-colid="${col.id}" data-colname="${col.label}" data-score="${row.tech[col.id]}">${scoreBadge(row.tech[col.id])}</td>`
                )
                .join("")}
              ${mktCols
                .map(
                  (col, i) =>
                    `<td class="score-cell ${i === mktCols.length - 1 ? "group-sep" : ""}" data-cid="${c.id}" data-colid="${col.id}" data-colname="${col.label}" data-score="${row.mkt[col.id]}">${scoreBadge(row.mkt[col.id])}</td>`
                )
                .join("")}
              <td class="note-col">${row.note}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    `;

    // 矩陣儲存格游標懸停跳出詳細說明
    table.querySelectorAll(".score-cell").forEach((td) => {
      td.addEventListener("mouseenter", (e) => {
        const company = nodeMap.get(td.dataset.cid);
        const score = Number(td.dataset.score);
        const note = matrixScores[company.id].note;
        showMatrixTooltip(company, td.dataset.colname, td.dataset.colid, score, note, e);
      });
      td.addEventListener("mousemove", positionTooltip);
      td.addEventListener("mouseleave", hideTooltip);
    });

    // 點擊公司跳轉到全景圖並鎖定
    table.querySelectorAll(".company-cell-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.goto;
        jumpToNodeInGraph(id);
      });
    });
  }

  // ==========================================================================
  // 9. 視圖三：集團股權 & 高壓晶圓製程綁定圖譜
  // ==========================================================================
  function renderAlliancesView() {
    const grid = document.getElementById("alliances-grid");
    grid.innerHTML = equityAlliances
      .map(
        (al) => `
      <div class="alliance-card" style="--al-color:${al.color}">
        <h4>${al.title}</h4>
        <p>${al.desc}</p>
        <div class="chip-wrap">
          ${al.members
            .map((mId) => {
              const n = nodeMap.get(mId);
              if (!n) return "";
              return `<button class="jump-chip" data-goto="${n.id}"><span class="dot" style="background:${getNodeColor(n)}"></span>${n.name}</button>`;
            })
            .join("")}
        </div>
      </div>`
      )
      .join("");

    grid.querySelectorAll(".jump-chip").forEach((btn) => {
      btn.addEventListener("click", () => jumpToNodeInGraph(btn.dataset.goto));
      btn.addEventListener("mouseenter", (e) => {
        const n = nodeMap.get(btn.dataset.goto);
        if (n) showNodeTooltip(n, e);
      });
      btn.addEventListener("mousemove", positionTooltip);
      btn.addEventListener("mouseleave", hideTooltip);
    });

    const processTiers = [
      {
        badge: "8吋 150nm – 110nm HV",
        color: "#f59e0b",
        title: "工控、車載傳統儀表與利基小尺寸",
        desc: "具備最成熟的高壓耐受度、極高可靠度與長達 10 年以上不斷貨保證，為車規與工控醫療防線。",
        meta: "主力代工：世界先進 (VIS)、和艦 (蘇州8吋)、華虹 8吋、聯電 8吋<br/>代表設計：奇景、矽創、力領、聯詠、天鈺"
      },
      {
        badge: "12吋 150nm – 80nm HV",
        color: "#38bdf8",
        title: "大尺寸 TV/IT LCD 與海量標準品",
        desc: "全球產能最龐大、價格競爭最激烈的成熟 12 吋戰場；合肥晶合集成崛起徹底改寫全球成本結構。",
        meta: "主力代工：晶合集成 (Nexchip)、力積電 (PSMC)、華虹無錫、粵芯<br/>代表設計：聯詠、集創北方、奕斯偉、天鈺、天德鈺、新相微"
      },
      {
        badge: "12吋 80nm – 55nm HV (TDDI)",
        color: "#10b981",
        title: "手機/平板/車載 In-Cell TDDI 與維修屏",
        desc: "將觸控與顯示整合為單晶片，涵蓋車載中控大屏 (LTPS TDDI) 與龐大的全球手機售後副廠維修生態。",
        meta: "主力代工：晶合集成、聯電、力積電、中芯、華虹、粵芯<br/>代表設計：奇景(車載)、奕力、格科微、天德鈺、敦泰、韋爾"
      },
      {
        badge: "12吋 40nm / 28nm / 22nm eHV",
        color: "#a855f7",
        title: "旗艦手機/穿戴/車載 AMOLED (高毛利門檻)",
        desc: "需內建龐大 SRAM 與亮度均勻性補償電路，製程與良率門檻極高；聯電與台積電領先，中芯/晶合全力追趕。",
        meta: "主力代工：聯電 (UMC)、台積電、三星/GF、中芯、晶合(40nm)、華虹(40nm)<br/>代表設計：聯詠、瑞鼎、Samsung/LX、雲英谷、集創北方"
      },
      {
        badge: "後段封測：金凸塊 + COF / COG / COP",
        color: "#f97316",
        title: "驅動 IC 專屬金凸塊封裝與寬溫/OLED 測試",
        desc: "晶圓出廠須長出細間距金凸塊 (Gold Bump)，大尺寸與窄邊框採薄膜覆晶 (COF)、中低階採玻璃覆晶 (COG)、柔性 OLED 採塑膠覆晶 (COP)，且 OLED 與車規測試時間拉長 2–3 倍。",
        meta: "台灣封測：頎邦 (全球第一)、南茂、久元 (測試/設備)、易華電 (COF捲帶)<br/>中國封測：頎中科技 (頎邦轉投資)、匯成股份 (合肥12吋)"
      }
    ];

    const pGrid = document.getElementById("process-grid");
    pGrid.innerHTML = processTiers
      .map(
        (p) => `
      <div class="process-card" style="border-top:3px solid ${p.color}">
        <span class="process-node-badge" style="background:${p.color}22;color:${p.color};border:1px solid ${p.color}55;">${p.badge}</span>
        <h4>${p.title}</h4>
        <p>${p.desc}</p>
        <div class="process-meta">${p.meta}</div>
      </div>`
      )
      .join("");
  }

  function jumpToNodeInGraph(nodeId) {
    hideTooltip();
    switchView("graph");
    const target = nodeMap.get(nodeId);
    if (!target) return;
    if (target.layer === "ddic" && state.regionFilter !== "ALL" && target.region !== state.regionFilter) {
      state.regionFilter = "ALL";
      syncRegionPills();
      renderGraphColumns();
    }
    state.activeScenario = "all";
    renderScenarioPills();
    state.pinnedNodeId = nodeId;
    requestAnimationFrame(() => {
      drawAllEdges();
      openDrawer(target);
      applyVisualState();
      const cardEl = cardElements.get(nodeId);
      if (cardEl) cardEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    });
  }

  // ==========================================================================
  // 10. 事件綁定與初始化
  // ==========================================================================
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const active = b.dataset.view === viewName;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    if (viewName === "graph") {
      requestAnimationFrame(() => {
        drawAllEdges();
        applyVisualState();
      });
    } else {
      closeDrawer();
    }
  }

  function syncRegionPills() {
    document.querySelectorAll("#region-pills .pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.region === state.regionFilter);
    });
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function initEvents() {
    // 分頁切換
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // 陣營篩選（全景圖）
    document.querySelectorAll("#region-pills .pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.regionFilter = btn.dataset.region;
        state.pinnedNodeId = null;
        closeDrawer();
        syncRegionPills();
        renderGraphColumns();
      });
    });

    // 陣營篩選（矩陣）
    document.querySelectorAll(".matrix-filter-bar .pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.matrixRegion = btn.dataset.mregion;
        document.querySelectorAll(".matrix-filter-bar .pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderMatrixTable();
      });
    });

    // 開關
    document.getElementById("toggle-hover-only").addEventListener("change", (e) => {
      state.hoverOnlyLines = e.target.checked;
      applyVisualState();
    });

    document.getElementById("toggle-equity").addEventListener("change", (e) => {
      state.showEquity = e.target.checked;
      applyVisualState();
      // 標章顯示/隱藏會改變卡片高度，重算曲線座標
      requestAnimationFrame(() => {
        drawAllEdges();
        applyVisualState();
      });
    });

    // 搜尋
    elSearchInput.addEventListener("input", () => {
      state.searchQuery = elSearchInput.value;
      elSearchClear.classList.toggle("hidden", !state.searchQuery);
      if (state.activeView !== "graph" && state.searchQuery.trim()) {
        switchView("graph");
      }
      state.pinnedNodeId = null;
      closeDrawer();
      applyVisualState();
    });

    elSearchClear.addEventListener("click", () => {
      elSearchInput.value = "";
      state.searchQuery = "";
      elSearchClear.classList.add("hidden");
      applyVisualState();
    });

    // 解除鎖定
    const unlockAll = () => {
      if (!state.pinnedNodeId) return;
      state.pinnedNodeId = null;
      closeDrawer();
      applyVisualState();
    };

    elBtnUnlock.addEventListener("click", unlockAll);
    document.getElementById("drawer-close").addEventListener("click", unlockAll);
    elGraphStage.addEventListener("click", unlockAll);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") unlockAll();
    });

    // 主題切換
    document.getElementById("theme-toggle").addEventListener("click", () => {
      const html = document.documentElement;
      const isDark = html.getAttribute("data-theme") === "dark";
      html.setAttribute("data-theme", isDark ? "light" : "dark");
      document.getElementById("theme-icon").textContent = isDark ? "☾" : "☀";
    });

    // 視窗縮放時重新計算 SVG 曲線座標
    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.activeView === "graph") {
          drawAllEdges();
          applyVisualState();
        }
      }, 120);
    });
  }

  // 啟動初始化
  renderScenarioPills();
  renderGraphColumns();
  renderMatrixTable();
  renderAlliancesView();
  initEvents();
})();
