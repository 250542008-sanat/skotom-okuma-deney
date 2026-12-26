#!/usr/bin/env python3
"""
analyze.py (Faz 2 — Sabit Fiksasyonlu Eksantrik PRL Okuma Deneyi)
Python standart kutuphanesi + matplotlib kullanir (scipy/pandas gerektirmez).

Ornek kullanim:
    python3 analyze.py eksantrik_prl_deney.csv --phase1-calib faz1_kamera_kalibrasyon_10x.csv
"""

import argparse
import csv
import math
import os
import statistics
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

if not os.environ.get("MPLCONFIGDIR"):
    os.environ["MPLCONFIGDIR"] = os.path.join(tempfile.gettempdir(), "mpl_skotom_faz2")

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ECC_CONDITIONS = ["Statik", "RSVP", "Kayan_Serit"]
ALL_CONDITIONS = ["Normal", "Statik", "RSVP", "Kayan_Serit"]
LABELS = {
    "Normal": "Normal\n(Referans)",
    "Statik": "Statik\nEksantrik",
    "RSVP": "RSVP\n(Kelime Akışı)",
    "Kayan_Serit": "Yatay\nKayan Şerit",
}
COLORS = {
    "Normal": "#64748b",
    "Statik": "#0f766e",
    "RSVP": "#0284c7",
    "Kayan_Serit": "#d97706",
}


# ---------------------------------------------------------------------------
# Exact Statistical Helpers (No scipy needed)
# ---------------------------------------------------------------------------
def _betacf(a: float, b: float, x: float) -> float:
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    d = 1.0 / (1e-30 if abs(d) < 1e-30 else d)
    h = d
    for m in range(1, 201):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        c = 1.0 + aa / (1e-30 if abs(c) < 1e-30 else c)
        d = 1.0 / (1e-30 if abs(d) < 1e-30 else d)
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        c = 1.0 + aa / (1e-30 if abs(c) < 1e-30 else c)
        d = 1.0 / (1e-30 if abs(d) < 1e-30 else d)
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 3e-12:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x))
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def t_two_sided_p(t_stat: float, df: float) -> float:
    if df <= 0 or math.isnan(t_stat):
        return math.nan
    return min(1.0, max(0.0, betainc(0.5 * df, 0.5, df / (df + t_stat * t_stat))))


def gammaincc(a: float, x: float) -> float:
    if x <= 0.0:
        return 1.0
    if x < a + 1.0:
        ap, total, term = a, 1.0 / a, 1.0 / a
        for _ in range(200):
            ap += 1.0
            term *= x / ap
            total += term
            if abs(term) < abs(total) * 1e-12:
                break
        return max(0.0, min(1.0, 1.0 - total * math.exp(-x + a * math.log(x) - math.lgamma(a))))
    b, c = x + 1.0 - a, 1e30
    d = 1.0 / max(b, 1e-30)
    h = d
    for i in range(1, 200):
        an = -i * (i - a)
        b += 2.0
        d = 1.0 / max(abs(an * d + b), 1e-30) * (1.0 if (an * d + b) >= 0 else -1.0)
        c = b + an / (1e-30 if abs(c) < 1e-30 else c)
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-12:
            break
    return max(0.0, min(1.0, math.exp(-x + a * math.log(x) - math.lgamma(a)) * h))


def rank_ties(vals):
    idx = sorted(enumerate(vals), key=lambda p: p[1])
    ranks = [0.0] * len(vals)
    i = 0
    while i < len(idx):
        j = i
        while j + 1 < len(idx) and abs(idx[j + 1][1] - idx[i][1]) < 1e-12:
            j += 1
        avg = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            ranks[idx[k][0]] = avg
        i = j + 1
    return ranks


def paired_t(a_vals, b_vals):
    diffs = [a - b for a, b in zip(a_vals, b_vals)]
    n = len(diffs)
    if n < 2:
        return {"n": n, "diff": math.nan, "t": math.nan, "df": max(0, n - 1), "p": math.nan, "dz": math.nan, "lo": math.nan, "hi": math.nan}
    md, sd = statistics.mean(diffs), statistics.stdev(diffs)
    if sd < 1e-12:
        return {"n": n, "diff": md, "t": 0.0 if abs(md) < 1e-12 else math.copysign(math.inf, md), "df": n - 1, "p": 1.0 if abs(md) < 1e-12 else 0.0, "dz": math.nan, "lo": md, "hi": md}
    se = sd / math.sqrt(n)
    t_stat = md / se
    lo_t, hi_t = 0.0, 20.0
    for _ in range(45):
        mid = 0.5 * (lo_t + hi_t)
        if t_two_sided_p(mid, n - 1) > 0.05:
            lo_t = mid
        else:
            hi_t = mid
    tc = 0.5 * (lo_t + hi_t)
    return {"n": n, "diff": md, "t": t_stat, "df": n - 1, "p": t_two_sided_p(t_stat, n - 1), "dz": md / sd, "lo": md - tc * se, "hi": md + tc * se}


def wilcoxon_exact(a_vals, b_vals):
    diffs = [a - b for a, b in zip(a_vals, b_vals) if abs(a - b) > 1e-12]
    n = len(diffs)
    if n == 0:
        return {"n": 0, "W": 0.0, "p": 1.0}
    ranks = rank_ties([abs(d) for d in diffs])
    w_plus = sum(r for d, r in zip(diffs, ranks) if d > 0)
    w_stat = min(w_plus, sum(ranks) - w_plus)
    if n <= 16:
        tot_r = sum(ranks)
        total = 1 << n
        extreme = 0
        for mask in range(total):
            wp = sum(ranks[i] for i in range(n) if (mask >> i) & 1)
            if min(wp, tot_r - wp) <= w_stat + 1e-9:
                extreme += 1
        return {"n": n, "W": w_stat, "p": min(1.0, extreme / total)}
    mean_w = n * (n + 1) / 4.0
    var_w = n * (n + 1) * (2 * n + 1) / 24.0
    z = max(0.0, (abs(w_plus - mean_w) - 0.5) / math.sqrt(var_w))
    return {"n": n, "W": w_stat, "p": math.erfc(z / math.sqrt(2.0))}


def friedman(rows, k=3):
    n = len(rows)
    if n < 2:
        return {"n": n, "chi2": math.nan, "df": k - 1, "p": math.nan}
    rs = [0.0] * k
    for r in rows:
        for j, rv in enumerate(rank_ties(r)):
            rs[j] += rv
    chi2 = max(0.0, (12.0 / (n * k * (k + 1))) * sum(x * x for x in rs) - 3.0 * n * (k + 1))
    return {"n": n, "chi2": chi2, "df": k - 1, "p": gammaincc(0.5 * (k - 1), 0.5 * chi2)}


def parse_bool(val):
    return str(val or "").strip().lower() in ("true", "1", "evet", "yes")


def fmt(v, d=1, s=""):
    return "--" if v is None or math.isnan(v) else f"{v:.{d}f}{s}"


def fmt_p(p):
    if p is None or math.isnan(p):
        return "--"
    return "<0.001" if p < 0.001 else f"{p:.3f}"


def plot_phase1_calibration(calib_csv: Path, out_path: Path):
    nos, errs, passed, limit = [], [], [], 57.1
    with calib_csv.open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            nos.append(f"#{r['TestNo']}")
            errs.append(float(r["Hata_px"]))
            passed.append(parse_bool(r["Gecti"]))
            limit = float(r["KabulSiniri_px"])

    fig, ax = plt.subplots(figsize=(8.6, 4.6), dpi=300)
    fig.patch.set_facecolor("white")
    ax.set_facecolor("#f8fafc")
    colors = ["#10b981" if ok else "#dc2626" for ok in passed]
    bars = ax.bar(nos, errs, color=colors, edgecolor="#1e293b", linewidth=0.7, zorder=3)
    ax.axhline(limit, color="#0284c7", linestyle="--", linewidth=1.6, label=f"Kabul Sınırı (≤%65 R = {limit:.1f} px)")
    ax.axhline(87.9, color="#475569", linestyle=":", linewidth=1.3, label="Skotom Yarıçapı (R = 87.9 px)")

    for bar, e in zip(bars, errs):
        ax.text(bar.get_x() + bar.get_width() / 2, e + 10, f"{e:.0f}", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

    ax.set_ylabel("Doğrulama Hatası (px)", fontsize=10.5, fontweight="bold")
    ax.set_title("Faz 1 — Standart RGB Web Kamerası 10× Kalibrasyon Sonucu (0/10 Geçti)", fontsize=12.5, fontweight="bold", pad=12)
    ax.set_ylim(0, max(errs) * 1.15)
    ax.legend(loc="upper right", fontsize=8.5)
    ax.grid(axis="y", linestyle="--", alpha=0.5, zorder=0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    plt.tight_layout()
    fig.savefig(out_path, dpi=300, bbox_inches="tight")
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description="Faz 2 Eksantrik PRL Deneyi analiz betigi")
    parser.add_argument("csv_file", nargs="?", help="Faz 2 deney CSV dosyasi")
    parser.add_argument("--phase1-calib", default=None, help="Opsiyonel Faz 1 kamera kalibrasyon CSV yolu")
    parser.add_argument("--include-invalid", action="store_true", help="Gecersiz kayitlari da dahil et")
    parser.add_argument("--outdir", default="analiz_cikti", help="Cikti klasoru")
    args = parser.parse_args()

    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)

    if args.phase1_calib:
        p1 = Path(args.phase1_calib)
        if p1.exists():
            p1_out = outdir / "grafik_faz1_kalibrasyon.png"
            plot_phase1_calibration(p1, p1_out)
            print(f"Faz 1 kalibrasyon grafigi yazildi: {p1_out}")

    if not args.csv_file:
        return

    csv_path = Path(args.csv_file)
    if not csv_path.exists():
        print(f"Hata: CSV bulunamadi: {csv_path}", file=sys.stderr)
        sys.exit(1)

    total_rows, excluded = 0, defaultdict(int)
    rows = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        for raw in csv.DictReader(f):
            cond = (raw.get("KosulKodu") or "").strip()
            if cond not in ALL_CONDITIONS:
                continue
            total_rows += 1
            if not parse_bool(raw.get("Gecerli")) and not args.include_invalid:
                excluded[(raw.get("GecersizlikNedeni") or "Gecersiz").strip()] += 1
                continue
            wc = float(raw["KelimeSayisi"])
            err = float(raw["Hata"])
            rows.append({
                "pid": raw["KatilimciID"].strip(),
                "cond": cond,
                "wpm": float(raw["Net_WPM"]),
                "err_pct": (err / wc * 100.0) if wc > 0 else 0.0,
                "comp_c": float(raw["AnlamaDogru"]),
                "comp_n": float(raw["AnlamaSoruSayisi"]),
                "fix_pct": float(raw["FiksasyonOrani_pct"]) if (raw.get("FiksasyonOrani_pct") or "").strip() else None,
            })

    if not rows:
        print("Hata: Filtreye uyan gecerli satir yok.", file=sys.stderr)
        sys.exit(1)

    # Aggregate 2 passages per participant-condition
    by_pc = defaultdict(list)
    for r in rows:
        by_pc[(r["pid"], r["cond"])].append(r)

    pids = sorted({r["pid"] for r in rows})
    summary = {}
    agg_wpm = defaultdict(dict)
    for cond in ALL_CONDITIONS:
        w_vals, e_vals, c_vals, f_vals = [], [], [], []
        for pid in pids:
            lst = by_pc.get((pid, cond))
            if not lst:
                continue
            mw = statistics.mean(x["wpm"] for x in lst)
            w_vals.append(mw)
            agg_wpm[pid][cond] = mw
            e_vals.append(statistics.mean(x["err_pct"] for x in lst))
            cn = sum(x["comp_n"] for x in lst)
            if cn > 0:
                c_vals.append(sum(x["comp_c"] for x in lst) / cn * 100.0)
            fs = [x["fix_pct"] for x in lst if x["fix_pct"] is not None]
            if fs:
                f_vals.append(statistics.mean(fs))
        summary[cond] = {
            "n": len(w_vals),
            "w_mean": statistics.mean(w_vals) if w_vals else math.nan,
            "w_med": statistics.median(w_vals) if w_vals else math.nan,
            "w_sd": statistics.stdev(w_vals) if len(w_vals) > 1 else 0.0,
            "w_vals": w_vals,
            "e_mean": statistics.mean(e_vals) if e_vals else math.nan,
            "e_sd": statistics.stdev(e_vals) if len(e_vals) > 1 else 0.0,
            "c_mean": statistics.mean(c_vals) if c_vals else math.nan,
            "f_mean": statistics.mean(f_vals) if f_vals else math.nan,
        }

    pairs = [
        ("RSVP", "Statik", "RSVP vs. Statik"),
        ("Kayan_Serit", "Statik", "Kayan Şerit vs. Statik"),
        ("RSVP", "Kayan_Serit", "RSVP vs. Kayan Şerit"),
    ]
    comps = []
    for a, b, lbl in pairs:
        av, bv = [], []
        for pid in pids:
            if a in agg_wpm[pid] and b in agg_wpm[pid]:
                av.append(agg_wpm[pid][a])
                bv.append(agg_wpm[pid][b])
        comps.append((lbl, paired_t(av, bv), wilcoxon_exact(av, bv)))

    complete = [[agg_wpm[p][c] for c in ECC_CONDITIONS] for p in pids if all(c in agg_wpm[p] for c in ECC_CONDITIONS)]
    fr = friedman(complete, k=3)

    excl_str = ", ".join(f"{k}: {v}" for k, v in sorted(excluded.items())) or "0"
    md = [
        "# Faz 2 — Sabit Fiksasyonlu Eksantrik (PRL) Okuma Analiz Raporu",
        "",
        f"- **Kaynak Dosya:** `{csv_path.name}`",
        f"- **Ham Satır / Analize Alınan:** {total_rows} / {len(rows)} ({len(pids)} katılımcı)",
        f"- **Elenen Geçersiz Satırlar:** {excl_str}",
        "",
        "## Koşullara Göre Katılımcı-Düzeyi Performans",
        "",
        "| Koşul | Katılımcı (N) | Ort. Net WPM | Medyan WPM | SS (WPM) | Hata (%) | Anlama (%) | Fiksasyon (%) |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for c in ALL_CONDITIONS:
        s = summary[c]
        md.append(
            f"| `{c}` | {s['n']} | {fmt(s['w_mean'])} | {fmt(s['w_med'])} | {fmt(s['w_sd'])} | "
            f"{fmt(s['e_mean'], 2, '%')} | {fmt(s['c_mean'], 1, '%')} | {fmt(s['f_mean'], 1, '%')} |"
        )

    md.extend([
        "",
        "## Eşleştirilmiş Karşılaştırmalar (Net WPM)",
        "",
        "| Karşılaştırma | Çift N | Δ WPM | %95 GA | Cohen's dz | t (df) | t p | Wilcoxon W | Wilcoxon p |",
        "| :--- | ---: | ---: | :--- | ---: | :--- | ---: | ---: | ---: |",
    ])
    for lbl, tt, wx in comps:
        ci = f"[{fmt(tt['lo'])}, {fmt(tt['hi'])}]" if not math.isnan(tt["lo"]) else "--"
        ttxt = f"{fmt(tt['t'], 2)} ({tt['df']})" if not math.isnan(tt["t"]) else "--"
        md.append(f"| **{lbl}** | {tt['n']} | {fmt(tt['diff'])} | {ci} | {fmt(tt['dz'], 2)} | {ttxt} | {fmt_p(tt['p'])} | {fmt(wx['W'])} | {fmt_p(wx['p'])} |")

    md.extend([
        "",
        f"### Friedman Testi (3 Eksantrik Koşul, n={fr['n']})",
        f"- **χ²_F (df={fr['df']}):** {fmt(fr['chi2'], 2)} | **p:** {fmt_p(fr['p'])}",
        "",
        "## Dürüst Yorum Notu",
        f"- Tüm bulgular sağlıklı gönüllülerde sabit 5° eksantrik okuma simülasyonudur; klinik hasta performansı iddiası içermez.",
    ])
    if len(complete) < 8:
        md.append(f"- Küçük örneklem uyarısı (`n={len(complete)}`): bulgular keşif amaçlı pilot düzeyindedir.")

    md_text = "\n".join(md) + "\n"
    (outdir / "ozet_tablo.md").write_text(md_text, encoding="utf-8")

    # Chart 1: WPM
    x = list(range(len(ALL_CONDITIONS)))
    means = [0.0 if math.isnan(summary[c]["w_mean"]) else summary[c]["w_mean"] for c in ALL_CONDITIONS]
    sds = [0.0 if math.isnan(summary[c]["w_sd"]) else summary[c]["w_sd"] for c in ALL_CONDITIONS]
    fig, ax = plt.subplots(figsize=(8.8, 5.2), dpi=300)
    fig.patch.set_facecolor("white")
    ax.set_facecolor("#f8fafc")
    bars = ax.bar(x, means, width=0.58, color=[COLORS[c] for c in ALL_CONDITIONS], edgecolor="#1e293b", linewidth=0.8, yerr=sds, capsize=5, zorder=3)
    for i, c in enumerate(ALL_CONDITIONS):
        pts = summary[c]["w_vals"]
        for j, v in enumerate(pts):
            off = 0.0 if len(pts) == 1 else ((j / (len(pts) - 1)) - 0.5) * 0.22
            ax.scatter(i + off, v, s=22, color="#0f172a", alpha=0.5, linewidths=0, zorder=4)
    ymax = max([m + s for m, s in zip(means, sds)] + [1.0])
    for bar, m, s, c in zip(bars, means, sds, ALL_CONDITIONS):
        ax.text(bar.get_x() + bar.get_width() / 2, m + s + ymax * 0.04, f"{m:.1f}\n(n={summary[c]['n']})", ha="center", va="bottom", fontsize=9, fontweight="bold")
    ax.set_ylim(0, ymax * 1.28)
    ax.set_xticks(x)
    ax.set_xticklabels([LABELS[c] for c in ALL_CONDITIONS], fontsize=9.5, fontweight="bold")
    ax.set_ylabel("Net Okuma Hızı (WPM)", fontsize=11, fontweight="bold")
    ax.set_title(f"Faz 2 — Eksantrik (5°) Okuma Hızı (±1 SS) | Friedman p={fmt_p(fr['p'])}", fontsize=12.5, fontweight="bold", pad=14)
    ax.grid(axis="y", linestyle="--", alpha=0.5, zorder=0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    plt.tight_layout()
    fig.savefig(outdir / "grafik_wpm.png", dpi=300, bbox_inches="tight")
    plt.close(fig)

    # Chart 2: Comprehension + Error dual panel
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.2, 4.9), dpi=300)
    fig.patch.set_facecolor("white")
    e_m = [0.0 if math.isnan(summary[c]["e_mean"]) else summary[c]["e_mean"] for c in ALL_CONDITIONS]
    e_s = [0.0 if math.isnan(summary[c]["e_sd"]) else summary[c]["e_sd"] for c in ALL_CONDITIONS]
    c_m = [0.0 if math.isnan(summary[c]["c_mean"]) else summary[c]["c_mean"] for c in ALL_CONDITIONS]

    ax1.set_facecolor("#f8fafc")
    ax1.bar(x, e_m, width=0.58, color=[COLORS[c] for c in ALL_CONDITIONS], edgecolor="#1e293b", linewidth=0.8, yerr=e_s, capsize=4, zorder=3)
    ym1 = max([m + s for m, s in zip(e_m, e_s)] + [1.0])
    ax1.set_ylim(0, ym1 * 1.28)
    ax1.set_xticks(x)
    ax1.set_xticklabels([LABELS[c] for c in ALL_CONDITIONS], fontsize=8.8, fontweight="bold")
    ax1.set_ylabel("Hata Oranı (%)", fontsize=10.5, fontweight="bold")
    ax1.set_title("Okuma Hata Oranı (±1 SS)", fontsize=11.5, fontweight="bold")
    ax1.grid(axis="y", linestyle="--", alpha=0.5, zorder=0)
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)

    ax2.set_facecolor("#f8fafc")
    bars2 = ax2.bar(x, c_m, width=0.58, color=[COLORS[c] for c in ALL_CONDITIONS], edgecolor="#1e293b", linewidth=0.8, zorder=3)
    for bar, m, c in zip(bars2, c_m, ALL_CONDITIONS):
        ax2.text(bar.get_x() + bar.get_width() / 2, m + 2.5, f"{m:.0f}%" if summary[c]["n"] > 0 else "--", ha="center", va="bottom", fontsize=9, fontweight="bold")
    ax2.axhline(25.0, color="#64748b", linestyle=":", linewidth=1.3, label="Şans düzeyi (%25 — 4 şık)")
    ax2.set_ylim(0, 118)
    ax2.set_xticks(x)
    ax2.set_xticklabels([LABELS[c] for c in ALL_CONDITIONS], fontsize=8.8, fontweight="bold")
    ax2.set_ylabel("Doğru Anlama (%)", fontsize=10.5, fontweight="bold")
    ax2.set_title("Metin İçi Anlama (3×4 Şık / Koşul Başı 6 Soru)", fontsize=11.5, fontweight="bold")
    ax2.legend(loc="lower right", fontsize=8.5)
    ax2.grid(axis="y", linestyle="--", alpha=0.5, zorder=0)
    ax2.spines["top"].set_visible(False)
    ax2.spines["right"].set_visible(False)

    plt.tight_layout(w_pad=2.4)
    fig.savefig(outdir / "grafik_anlama_ve_hata.png", dpi=300, bbox_inches="tight")
    plt.close(fig)

    print(md_text)
    print(f"Ciktilar: {outdir / 'ozet_tablo.md'}, {outdir / 'grafik_wpm.png'}, {outdir / 'grafik_anlama_ve_hata.png'}")


if __name__ == "__main__":
    main()
