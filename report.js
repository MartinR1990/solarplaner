// PDF-Bericht (A4 hoch). Wird erst beim Klick geladen.
import { MONTHS, MDAYS, pickBest } from './engine.js';
import * as C from './charts.js';
const nf = (v, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const lib = () => window.jspdf ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = ok; s.onerror = () => no(new Error('PDF-Bibliothek fehlt')); document.head.append(s); });
async function png(svg, k = 2.5) { const i = new Image(); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await i.decode(); const c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.93); }

export async function report(o) {
  await lib(); const { S, h, r, t, map, scan, rows, compassName, flat } = o, d = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true }), L = 16, W = 178, T = C.LIGHT; let y = 0;
  const ink = () => d.setTextColor(25, 31, 38), sec = () => d.setTextColor(92, 102, 114), font = (s, b) => { d.setFont('helvetica', b ? 'bold' : 'normal'); d.setFontSize(s); };
  const need = q => { if (y + q > 280) { d.addPage(); y = 20; } };
  const h2 = (s, keep = 40) => { need(keep); font(13, 1); ink(); d.text(s, L, y); y += 6; };
  const para = (s, w = W, size = 9.5) => { font(size); sec(); const q = d.splitTextToSize(s, w); need(q.length * size * 0.45 + 2); d.text(q, L, y); y += q.length * size * 0.45 + 2; };
  const chart = async (c, w, hh, x = L) => { d.addImage(await png(c.svg), 'JPEG', x, y, w, hh); };
  const legend = (items, x = L) => { font(8.5); for (const [c, n] of items) { d.setFillColor(c); d.roundedRect(x, y - 2.4, 2.8, 2.8, 0.6, 0.6, 'F'); sec(); d.text(n, x + 4, y); x += d.getTextWidth(n) + 10; } y += 6; };
  const table = (head, body, widths, foot, colors) => {
    const sum = widths.reduce((a, b) => a + b, 0), ws = widths.map(w => w / sum * W), rowH = 6; const line = (cs, bold, color) => { font(8.8, bold); let x = L; cs.forEach((c, i) => { const s = String(c); if (i === 0) { if (color) { d.setFillColor(color); d.roundedRect(x, y - 2.5, 2.6, 2.6, 0.5, 0.5, 'F'); } d.text(d.splitTextToSize(s, ws[0] - 2)[0], x + (color ? 4.2 : 0), y); } else d.text(s, x + ws[i] - 1, y, { align: 'right' }); x += ws[i]; }); d.setDrawColor(219, 225, 231); d.setLineWidth(0.2); d.line(L, y + 1.9, L + W, y + 1.9); y += rowH; };
    need(rowH * 3); sec(); line(head); ink(); body.forEach((b, i) => { need(rowH); ink(); line(b, false, colors && colors[i]); }); if (foot) line(foot, true); y += 4;
  };
  // Seite 1
  d.setFillColor(23, 50, 77); d.rect(0, 0, 210, 30, 'F'); d.setTextColor(255); font(19, 1); d.text((o.balkon ? 'Balkonkraftwerk ' : 'Solarplanung ') + h.title, L, 14); font(10); d.text(`Bericht vom ${new Date().toLocaleDateString('de-DE')}`, L, 21.5); y = 37;
  const iw = 1600, ih = 860; d.addImage(o.scene.snapshot(iw, ih), 'JPEG', L, y, W, W * ih / iw); y += W * ih / iw + 5; font(8.5); sec(); d.text(`Ansicht im ${MONTHS[S.month]} um ${o.clock(S.hour)} Uhr`, L, y); y += 9;
  const k = [['Jahresertrag', nf(t.kwh) + ' kWh'], ['Anlagengröße', o.size(t.kwp)], ['Module', `${t.count} × ${S.wp} Wp`], ['Ertrag je kWp', nf(t.spec) + ' kWh'], ['Schattenverlust', nf(t.shade * 100, 1) + ' %']]; k.forEach(([a, b], i) => { const x = L + i * W / 5; font(8.5); sec(); d.text(a, x, y); font(13.5, 1); ink(); d.text(b, x, y + 6.5); }); y += 17;
  h2('Dachflächen'); const srt = [...rows].sort((a, b) => b.s.spec - a.s.spec);
  table(['Fläche', 'Neigung', 'Richtung', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten', 'Optimum'], srt.map(q => [q.r.name + (q.c.on ? '' : ' (aus)'), nf(q.c.tilt) + '°', q.c.ew ? 'Ost-West' : compassName(flat(q.r) ? q.c.az : q.r.az), q.s.count, nf(q.s.kwp, 1), nf(q.s.kwh), nf(q.s.spec), nf(q.s.shade * 100) + ' %', q.pct == null || q.c.ew ? '–' : nf(q.pct * 100) + ' %']), [50, 15, 18, 15, 12, 20, 20, 17, 17], ['Belegt', '', '', t.count, nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100) + ' %', ''], srt.map(q => T.cat[q.i]));
  para('Optimum: Anteil am bestmöglichen Ertrag je Modul, wenn Neigung und Himmelsrichtung an dieser Stelle frei wählbar wären.', W, 8.5);
  // Seite 2
  d.addPage(); y = 20; const se = t.on.map(i => ({ name: h.roofs[i].name, color: T.cat[i], v: Array.from(r.roofs[i].month) })), sum = MONTHS.map((_, m) => se.reduce((s, q) => s + q.v[m], 0));
  h2('Ertrag pro Monat'); await chart(C.monthly(T, 760, 290, se, -1), W, W * 290 / 760); y += W * 290 / 760 + 5; if (se.length > 1) legend(se.map(q => [q.color, q.name])); y += 2;
  table(['Monat', ...se.map(q => q.name), 'Summe kWh', 'kWh pro Tag'], MONTHS.map((m, i) => [m, ...se.map(q => nf(q.v[i])), nf(sum[i]), nf(sum[i] / MDAYS[i], 1)]), [22, ...se.map(() => 30), 24, 24], ['Jahr', ...se.map(q => nf(q.v.reduce((a, b) => a + b, 0))), nf(t.kwh), nf(t.kwh / 365, 1)]);
  h2(`Tagesverlauf im ${MONTHS[S.month]}`, 80); await chart(C.daily(T, 760, 250, r.live.day, o.avg, S.month, S.hour), W, W * 250 / 760); y += W * 250 / 760 + 5; legend([[T.sun, 'klarer Himmel'], [T.avg, 'Durchschnitt des Monats']]);
  // Seite 3
  d.addPage(); y = 20; const R = h.roofs[o.sel], c = o.cfg[o.sel], cur = { tilt: c.tilt, az: flat(R) ? c.az : R.az }, row = rows[o.sel], b = pickBest(scan);
  h2(`Optimale Ausrichtung: ${R.name}`); para(`Am besten wären ${map.best.tilt}° Neigung nach ${compassName(map.best.az)} (${map.best.az}°) mit ${nf(map.best.y)} kWh je kWp. Die eingestellte Lage erreicht ${nf(row.pct * 100)} % davon. Empfehlung ${c.n == null ? 'für die ganze Fläche' : 'für die gewählte Anzahl'}: ${b.par ? 'Montage parallel zum Dach' : b.tilt + '° Aufstellwinkel'} mit ${b.count === 1 ? 'einem Modul' : b.count + ' Modulen'} und ${nf(b.kwh)} kWh im Jahr.`);
  y += 1; const hw = 87, hh = hw * 300 / 460; await chart(C.heat(T, 460, 300, map, cur, T.cat[o.sel]), hw, hh); await chart(C.sunpath(T, 460, 300, h, map, S.month, S.hour), hw, hh, L + W - hw); y += hh + 5; font(8.5); sec(); d.text(`Ertrag je kWp: dunkel ${nf(Math.min(...map.val))}, hell ${nf(map.best.y)} kWh`, L, y); d.text('Sonnenbahn, grau Gebäude, grün Bäume', L + W - hw, y); y += 10;
  const steps = scan.length > 14 ? scan.filter(s => s.par || s.tilt % 10 === 0) : scan;   // lange Winkelreihe nur in 10°-Schritten drucken
  h2('Ertrag nach Aufstellwinkel'); table(['Winkel', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp'], steps.map(s => [s.tilt + '°' + (s.par ? ' (wie Dach)' : ''), s.count, nf(s.kwp, 1), nf(s.kwh), nf(s.spec)]), [40, 25, 25, 35, 35]);
  if (o.cmp.length > 1) { h2('Alle Häuser im Vergleich'); table(o.CMP.filter((_, i) => i !== 1), o.cmp.map(q => q.filter((_, i) => i !== 1)), [45, 20, 20, 30, 30, 25]); }
  h2('Annahmen und Quellen', 50); para(`Modul 1,76 × 1,13 m mit ${S.wp} Wp, Systemverluste ${S.loss} %, Bäume ${S.trees ? 'berücksichtigt, im Winter kahl' : 'nicht berücksichtigt'}.${o.balkon ? ` Der Wechselrichter gibt höchstens 800 W ab, dadurch gehen ${nf(t.cut)} kWh im Jahr verloren. Zulässig sind bis zu 2.000 Wp Modulleistung und eine Anmeldung im Marktstammdatenregister ist Pflicht.` : ''}`); o.sources.forEach(s => para(s));
  const n = d.getNumberOfPages(); for (let i = 1; i <= n; i++) { d.setPage(i); font(8.5); sec(); d.text(`${h.title}, Seite ${i} von ${n}`, L + W, 290, { align: 'right' }); }
  const name = `${o.balkon ? 'Balkonkraftwerk' : 'Solarplanung'} ${h.title}.pdf`; if (o.raw) return d; d.save(name); return name;
}
