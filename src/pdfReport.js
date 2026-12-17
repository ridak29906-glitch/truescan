import { jsPDF } from 'jspdf';

const C = {
  obsidian: [11, 13, 15],
  cardDark: [20, 24, 28],
  lime: [209, 254, 23],
  white: [255, 255, 255],
  offWhite: [248, 250, 252],
  borderLight: [226, 232, 240],
  ink: [15, 23, 42],
  muted: [100, 116, 139],
  lightMuted: [156, 163, 175],
  green: [16, 185, 129],
  red: [239, 68, 68],
  amber: [245, 158, 11],
  cyan: [6, 182, 212],
  slate: [148, 163, 184],
};

function toneRgb(code) {
  const k = String(code || '').toUpperCase();
  if (k === 'AUTHENTIC') return C.green;
  if (k === 'AI_GENERATED') return C.red;
  if (k === 'HUMANIZED_AI') return C.amber;
  if (k === 'HYBRID') return C.cyan;
  return C.slate;
}

function cleanText(s) {
  if (!s) return '';
  return String(s)
    .replace(/\[?[A-Z]+\]\s*Reviewed[^\n.]*\.?/gi, '')
    .replace(/Audited\s+\d+-wall\s+ForensicEvidencePacket[^.]*\.?/gi, '')
    .replace(/ForensicEvidencePacket/gi, 'forensic evidence')
    .replace(/\bW(?:0[1-9]|[1-3][0-9]|40)\b[:\s-]*/g, '')
    .replace(/\(?\bsess_[a-zA-Z0-9_-]+\)?/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function drawEditorialChrome(doc, pageNum, sectionTitle) {
  const W = 210;
  const H = 297;
  // White editorial canvas
  doc.setFillColor(...C.white);
  doc.rect(0, 0, W, H, 'F');

  // Top-left geometric corner accent (Cermati editorial style)
  doc.setFillColor(...C.obsidian);
  doc.triangle(0, 0, 16, 0, 0, 16, 'F');
  doc.setFillColor(...C.lime);
  doc.triangle(0, 0, 9, 0, 0, 9, 'F');

  // Running header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...C.ink);
  doc.text('TRUE SCAN AI', 20, 13);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C.muted);
  doc.text(`  |  ${sectionTitle}`, 44, 13);

  doc.setDrawColor(...C.borderLight);
  doc.setLineWidth(0.35);
  doc.line(20, 17, W - 16, 17);

  // Footer + bottom-right diagonal page badge
  doc.setDrawColor(...C.borderLight);
  doc.line(16, H - 15, W - 22, H - 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...C.muted);
  doc.text('True Scan AI · Multi-Agent Forensic Verification Report', 16, H - 9);

  doc.setFillColor(...C.obsidian);
  doc.triangle(W - 22, H, W, H, W, H - 22, 'F');
  doc.setFillColor(...C.lime);
  doc.triangle(W - 5, H, W, H, W, H - 5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...C.lime);
  doc.text(String(pageNum).padStart(2, '0'), W - 8.5, H - 5.5, { align: 'right' });
}

function drawDonutGauge(doc, cx, cy, r, pct, colorRgb, label) {
  // Background ring
  const steps = 72;
  doc.setLineWidth(4.5);
  doc.setDrawColor(226, 232, 240);
  for (let i = 0; i < steps; i++) {
    const a1 = (i / steps) * Math.PI * 2;
    const a2 = ((i + 1) / steps) * Math.PI * 2;
    doc.line(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cx + Math.cos(a2) * r, cy + Math.sin(a2) * r);
  }
  // Active arc
  const activeSteps = Math.max(1, Math.round((Math.min(100, Math.max(0, pct)) / 100) * steps));
  doc.setDrawColor(...colorRgb);
  for (let i = 0; i < activeSteps; i++) {
    const a1 = -Math.PI / 2 + (i / steps) * Math.PI * 2;
    const a2 = -Math.PI / 2 + ((i + 1) / steps) * Math.PI * 2;
    doc.line(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cx + Math.cos(a2) * r, cy + Math.sin(a2) * r);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...C.ink);
  doc.text(`${Math.round(pct)}%`, cx, cy + 2, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...C.muted);
  doc.text(label, cx, cy + 8, { align: 'center' });
}

export function downloadForensicPdf(report) {
  if (!report) return;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  const H = 297;

  const modality = String(report.modality || 'text').toUpperCase();
  const verdict = report.verdict || {};
  const code = String(verdict.code || 'AUTHENTIC').toUpperCase();
  const accent = toneRgb(code);
  const aiPct = verdict.ai_probability_pct ?? 50;
  const authPct = verdict.authentic_pct ?? (100 - aiPct);
  const displayPct = code === 'AUTHENTIC' ? authPct : aiPct;
  const gaugeCaption = code === 'AUTHENTIC' ? 'AUTHENTIC' : code === 'HUMANIZED_AI' ? 'HUMANIZED AI' : code === 'HYBRID' ? 'HYBRID' : 'AI SIGNAL';
  const verdictLabelMap = {
    AUTHENTIC: `HUMAN AUTHENTIC · ${authPct}% VERIFIED`,
    AI_GENERATED: `AI-GENERATED · ${aiPct}% CONFIRMED`,
    HUMANIZED_AI: `HUMANIZED AI · ${aiPct}% DETECTED`,
    HYBRID: 'HYBRID · MIXED ORIGIN',
  };
  const verdictTitle = verdictLabelMap[code] || code;
  const resolvedBy = String(verdict.resolved_by || report.selected_agent || 'TITAN').toUpperCase();
  const modeLabel = (report.mode === 'swarm' || report.mode === 'deep_swarm' || resolvedBy === 'ALEXANDER') ? 'Deep Swarm (5-Agent)' : 'Standard';
  const fileMeta = report.file_meta || {};
  const assetName = fileMeta.filename || `${modality} Submission`;
  const signalQuality = String(fileMeta.signal_quality || 'High').replace(/_/g, ' ');
  const certHash = verdict.certificate_sha256 || report.scan_id || 'VERIFIED-LOCAL';
  const dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

  // =========================================================================
  // PAGE 1 — FULL-BLEED OBSIDIAN & NEON-LIME EDITORIAL COVER
  // =========================================================================
  doc.setFillColor(...C.obsidian);
  doc.rect(0, 0, W, H, 'F');

  // Subtle decorative forensic radar rings (top-right)
  doc.setDrawColor(34, 42, 48);
  doc.setLineWidth(0.4);
  [36, 56, 78, 102].forEach((rad) => {
    doc.circle(W - 22, 58, rad, 'S');
  });
  doc.setDrawColor(209, 254, 23);
  doc.setLineWidth(0.3);
  doc.circle(W - 22, 58, 16, 'S');

  // Top-left TRUE SCAN neon-lime pill
  doc.setFillColor(...C.lime);
  doc.roundedRect(20, 22, 40, 10, 5, 5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...C.obsidian);
  doc.text('TRUE SCAN', 40, 28.6, { align: 'center' });

  // Cover Eyebrow + Main Display Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...C.lime);
  doc.text('MULTI-AGENT FORENSIC VERIFICATION', 20, 62);

  doc.setFontSize(34);
  doc.setTextColor(...C.white);
  doc.text('FORENSIC', 20, 78);
  doc.text('VERIFICATION', 20, 92);
  doc.text('REPORT.', 20, 106);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...C.lightMuted);
  doc.text('Programmatic multi-layer signal integrity & agent adjudication brief.', 20, 118);

  // Verdict Hero Card on Cover
  doc.setFillColor(...C.cardDark);
  doc.roundedRect(20, 134, W - 40, 56, 4, 4, 'F');
  doc.setFillColor(...accent);
  doc.rect(20, 134, 3.5, 56, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...accent);
  doc.text('FINAL RULING', 30, 146);

  doc.setFontSize(18);
  doc.setTextColor(...C.white);
  doc.text(verdictTitle, 30, 158);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...C.lightMuted);
  const coverSummary = cleanText(verdict.summary || verdict.narrative || `Evaluated via ${modeLabel} by Agent ${resolvedBy}.`);
  const coverLines = doc.splitTextToSize(coverSummary, W - 64).slice(0, 3);
  doc.text(coverLines, 30, 169);

  // 2x2 Cover Metadata Grid
  const metaBoxes = [
    ['MODALITY', modality],
    ['SCAN MODE', modeLabel],
    ['RESOLVING AGENT', `AGENT ${resolvedBy}`],
    ['INSPECTED ASSET', String(assetName).slice(0, 34)],
  ];
  metaBoxes.forEach(([k, v], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = 20 + col * 87;
    const by = 204 + row * 24;
    doc.setFillColor(18, 21, 25);
    doc.roundedRect(bx, by, 83, 19, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...C.lime);
    doc.text(k, bx + 6, by + 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...C.white);
    doc.text(v, bx + 6, by + 14.5);
  });

  // Cover Footer SHA-256 Stamp
  doc.setDrawColor(38, 44, 52);
  doc.line(20, 266, W - 20, 266);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...C.lightMuted);
  doc.text(`GENERATED: ${dateStr}`, 20, 274);
  doc.text(`SHA-256 CERTIFICATE: ${String(certHash).slice(0, 44)}`, 20, 280);

  // =========================================================================
  // PAGE 2 — EXECUTIVE SUMMARY, DONUT GAUGE & RESOLVING AGENT BRIEF
  // =========================================================================
  doc.addPage();
  drawEditorialChrome(doc, 2, 'EXECUTIVE SUMMARY');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...C.ink);
  doc.text('Executive Verdict & Trust Assessment', 20, 30);

  // Donut Gauge Card (left) + 3 KPI Cards (right)
  doc.setFillColor(...C.offWhite);
  doc.setDrawColor(...C.borderLight);
  doc.roundedRect(20, 36, 62, 54, 4, 4, 'FD');
  drawDonutGauge(doc, 51, 61, 16, displayPct, accent, gaugeCaption);

  const walls = report.walls || [];
  const triggeredCnt = walls.filter((w) => w.status === 'TRIGGERED').length;
  const clearedCnt = walls.filter((w) => w.status === 'CLEARED').length;
  const kpis = [
    ['SIGNAL QUALITY', signalQuality.toUpperCase(), 'Media integrity pre-check'],
    ['FORENSIC SIGNALS', `${triggeredCnt} Flagged / ${clearedCnt} Cleared`, `${walls.length} total checks evaluated`],
    ['RESOLVING ENGINE', `AGENT ${resolvedBy}`, `${modeLabel} verification`],
  ];
  kpis.forEach(([k, val, sub], idx) => {
    const ky = 36 + idx * 19;
    doc.setFillColor(...C.offWhite);
    doc.setDrawColor(...C.borderLight);
    doc.roundedRect(86, ky, W - 106, 16, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...C.muted);
    doc.text(k, 91, ky + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...C.ink);
    doc.text(val, 91, ky + 12.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...C.muted);
    doc.text(sub, W - 24, ky + 12.2, { align: 'right' });
  });

  // Resolving Agent 4-Sentence Narrative Card
  const chain = report.agent_chain || {};
  const resolvingNode = chain[resolvedBy.toLowerCase()] || chain.alexander || chain.orion || chain.jupiter || chain.mars || chain.titan || {};
  const narrativeRaw = cleanText(
    resolvingNode.summary ||
    resolvingNode.narrative ||
    verdict.narrative ||
    verdict.summary ||
    'All available forensic checks were evaluated against modality baselines.'
  );
  const narrativeLines = doc.splitTextToSize(narrativeRaw, W - 52);
  const narBoxH = Math.max(36, 18 + narrativeLines.length * 5.2);

  doc.setFillColor(...C.obsidian);
  doc.roundedRect(20, 98, W - 40, narBoxH, 4, 4, 'F');
  doc.setFillColor(...C.lime);
  doc.rect(20, 98, 3, narBoxH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...C.lime);
  doc.text(`AGENT ${resolvedBy} · OFFICIAL RULING BRIEF`, 28, 108);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...C.white);
  doc.text(narrativeLines, 28, 116);

  // Why True Scan AI Made This Call
  let yCur = 98 + narBoxH + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...C.ink);
  doc.text('Key Forensic Takeaways', 20, yCur);
  yCur += 6;

  const whyList = (verdict.why_verdict_reasons || report.why_verdict_reasons || [])
    .map(cleanText)
    .filter(Boolean)
    .slice(0, 5);
  const bullets = whyList.length > 0 ? whyList : [coverSummary];

  bullets.forEach((b, idx) => {
    const bLines = doc.splitTextToSize(b, W - 56);
    const bh = Math.max(12, 6 + bLines.length * 4.6);
    if (yCur + bh > H - 24) return;
    doc.setFillColor(...C.offWhite);
    doc.setDrawColor(...C.borderLight);
    doc.roundedRect(20, yCur, W - 40, bh, 2.5, 2.5, 'FD');
    doc.setFillColor(...accent);
    doc.circle(26.5, yCur + bh / 2, 2.2, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...C.ink);
    doc.text(bLines, 32, yCur + 6);
    yCur += bh + 3.5;
  });

  // =========================================================================
  // PAGE 3 — FORENSIC SIGNAL BREAKDOWN & HORIZONTAL BAR CHART
  // =========================================================================
  if (walls.length > 0) {
    doc.addPage();
    drawEditorialChrome(doc, 3, 'FORENSIC SIGNAL AUDIT');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...C.ink);
    doc.text('Forensic Signal Profile & Check Breakdown', 20, 30);

    // Vector Horizontal Bar Chart (Top 10 Walls)
    const chartWalls = walls.slice(0, 10);
    doc.setFillColor(...C.offWhite);
    doc.setDrawColor(...C.borderLight);
    const chartH = 12 + chartWalls.length * 8.2;
    doc.roundedRect(20, 35, W - 40, chartH, 4, 4, 'FD');

    chartWalls.forEach((w, i) => {
      const ry = 43 + i * 8.2;
      const name = cleanText(w.label || w.name || w.wall_name || `Check ${i + 1}`).slice(0, 32);
      const st = String(w.status || 'CLEARED').toUpperCase();
      const rawScore = typeof w.ai_probability === 'number' ? Math.round(w.ai_probability * 100) : (st === 'TRIGGERED' ? 92 : st === 'CLEARED' ? 12 : 0);
      const barCol = st === 'TRIGGERED' ? C.red : st === 'CLEARED' ? C.green : st === 'BLINDED' ? C.amber : C.slate;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...C.ink);
      doc.text(name, 25, ry + 3);

      // Bar track
      const barX = 94;
      const barMaxW = 76;
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(barX, ry - 0.5, barMaxW, 4, 1.5, 1.5, 'F');
      if (rawScore > 0) {
        doc.setFillColor(...barCol);
        doc.roundedRect(barX, ry - 0.5, Math.max(3, (rawScore / 100) * barMaxW), 4, 1.5, 1.5, 'F');
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...barCol);
      doc.text(st, W - 24, ry + 3, { align: 'right' });
    });

    // Detailed Signal Cards below chart
    let sy = 35 + chartH + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...C.ink);
    doc.text('Plain-Language Check Observations', 20, sy);
    sy += 5;

    chartWalls.forEach((w, i) => {
      const st = String(w.status || 'CLEARED').toUpperCase();
      const barCol = st === 'TRIGGERED' ? C.red : st === 'CLEARED' ? C.green : st === 'BLINDED' ? C.amber : C.slate;
      const title = cleanText(w.label || w.name || w.wall_name || `Check ${i + 1}`);
      const obs = cleanText(w.plain_reason || w.summary || w.explanation || 'Completed within modality parameters.');
      const obsLines = doc.splitTextToSize(obs, W - 52).slice(0, 2);
      const cardH = 8 + obsLines.length * 4.2;
      if (sy + cardH > H - 22) return;

      doc.setFillColor(...C.offWhite);
      doc.setDrawColor(...C.borderLight);
      doc.roundedRect(20, sy, W - 40, cardH, 2.5, 2.5, 'FD');
      doc.setFillColor(...barCol);
      doc.rect(20, sy, 2.5, cardH, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...C.ink);
      doc.text(title, 26, sy + 5.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...barCol);
      doc.text(st, W - 24, sy + 5.5, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...C.muted);
      doc.text(obsLines, 26, sy + 10.2);

      sy += cardH + 3;
    });
  }

  // =========================================================================
  // PAGE 4 — AGENT DELIBERATION & RECOMMENDATIONS (if Swarm or Guidance)
  // =========================================================================
  const agentKeys = ['titan', 'mars', 'jupiter', 'orion', 'alexander'].filter((k) => chain[k]);
  const recs = (report.recommendations || verdict.recommendations || (report.findings || {}).recommendations || []).map(cleanText).filter(Boolean).slice(0, 4);

  if (agentKeys.length > 0 || recs.length > 0) {
    const pNum = walls.length > 0 ? 4 : 3;
    doc.addPage();
    drawEditorialChrome(doc, pNum, 'AGENT DELIBERATION & GUIDANCE');

    let dy = 30;
    if (agentKeys.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(...C.ink);
      doc.text('Multi-Agent Deliberation Summary', 20, dy);
      dy += 8;

      agentKeys.forEach((k) => {
        const node = chain[k] || {};
        const aName = k.toUpperCase();
        const aVerdict = String(node.verdict_code || code).toUpperCase();
        const aCol = toneRgb(aVerdict);
        const aText = cleanText(node.summary || node.narrative || node.reasoning || 'Completed independent forensic review.');
        const aLines = doc.splitTextToSize(aText, W - 52).slice(0, 3);
        const boxH = 11 + aLines.length * 4.4;
        if (dy + boxH > H - 45) return;

        doc.setFillColor(...C.offWhite);
        doc.setDrawColor(...C.borderLight);
        doc.roundedRect(20, dy, W - 40, boxH, 3, 3, 'FD');
        doc.setFillColor(...aCol);
        doc.rect(20, dy, 3, boxH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...C.ink);
        doc.text(`AGENT ${aName}`, 27, dy + 6.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...aCol);
        doc.text(aVerdict.replace(/_/g, ' '), W - 24, dy + 6.5, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...C.muted);
        doc.text(aLines, 27, dy + 11.5);

        dy += boxH + 4;
      });
    }

    if (recs.length > 0 && dy < H - 50) {
      dy += 4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...C.ink);
      doc.text('Verification Guidance', 20, dy);
      dy += 6;

      recs.forEach((r) => {
        const rLines = doc.splitTextToSize(r, W - 50).slice(0, 2);
        const rh = 7 + rLines.length * 4.2;
        if (dy + rh > H - 22) return;
        doc.setFillColor(...C.offWhite);
        doc.setDrawColor(...C.borderLight);
        doc.roundedRect(20, dy, W - 40, rh, 2.5, 2.5, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...C.ink);
        doc.text(rLines, 26, dy + 6);
        dy += rh + 3;
      });
    }
  }

  const safeId = String(report.scan_id || 'report').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 18) || 'report';
  doc.save(`TrueScan-Report-${safeId}.pdf`);
}
