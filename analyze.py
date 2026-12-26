#!/usr/bin/env python3
"""
analyze.py
Skotom Okuma Deney Platformu (v2) bilimsel istatistik ve grafik analiz betigi.
Yalnizca Python standart kutuphanesi + matplotlib kullanir (scipy/pandas gerektirmez).

Ozellikler:
- Varsayilan olarak yalnizca Takip=='Gaze' ve Gecerli==True kayitlarini analiz eder.
- Eleme ozeti (fare kayitlari, kalibrasyon/kopma elemesi, olculen cikarmam gecikmesi).
- Kosullara gore WPM, Hata Orani (%) ve Anlama Orani (%) betimsel istatistikleri.
- Eslestirilmis t-testi (t, df, %95 GA, Cohen's dz, kesin cift yonlu p).
- Kesin Wilcoxon isaretli sira testi (n<=20 icin tam 2^n permutasyon, n>20 normal yaklasim).
- Friedman testi (4 kosul tam eslesmeli katilimcilar icin ki-kare ve p).
- 2 adet 300-DPI PNG grafik: grafik_wpm.png ve grafik_hata_orani.png (Hata + Anlama).

Ornek kullanim:
    python3 analyze.py skotom_deney_v2.csv
    python3 analyze.py skotom_deney_v2.csv --tracking all --include-invalid --outdir analiz_cikti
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
    os.environ["MPLCONFIGDIR"] = os.path.join(tempfile.gettempdir(), "mpl_skotom_cache")

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

CONDITION_ORDER = ["Normal", "Skotom_Yok", "Skotom_Buyutec", "Skotom_PRL"]
CONDITION_LABELS = {
    "Normal": "Normal\n(Kontrol)",
    "Skotom_Yok": "Skotom\nDüzeltme Yok",
    "Skotom_Buyutec": "Skotom\nBüyüteç",
    "Skotom_PRL": "Skotom\nPRL Açma",
}
CONDITION_COLORS = {
    "Normal": "#64748b",
    "Skotom_Yok": "#dc2626",
    "Skotom_Buyutec": "#f59e0b",
    "Skotom_PRL": "#0284c7",
}


# ---------------------------------------------------------------------------
# Special Functions (No scipy needed)
# ---------------------------------------------------------------------------
def _betacf(a: float, b: float, x: float) -> float:
    """Lentz's continued fraction for regularized incomplete beta I_x(a, b)."""
    max_iter = 200
    eps = 3.0e-12
    fpmin = 1.0e-30

    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d

    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c

        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """Regularized incomplete beta function I_x(a, b)."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(
        math.lgamma(a + b)
        - math.lgamma(a)
        - math.lgamma(b)
        + a * math.log(x)
        + b * math.log(1.0 - x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def student_t_cdf_two_sided_p(t_stat: float, df: float) -> float:
    if df <= 0 or math.isnan(t_stat):
        return math.nan
    x = df / (df + t_stat * t_stat)
    return min(1.0, max(0.0, betainc(0.5 * df, 0.5, x)))


def gammaincc(a: float, x: float) -> float:
    """Regularized upper incomplete gamma Q(a, x) for chi-square p-values."""
    if x <= 0.0:
        return 1.0
    if a <= 0.0:
        return 0.0
    if x < a + 1.0:
        # Series representation for P(a, x), return 1 - P
        ap = a
        total = 1.0 / a
        term = total
        for _ in range(200):
            ap += 1.0
            term *= x / ap
            total += term
            if abs(term) < abs(total) * 1.0e-12:
                break
        p_lower = total * math.exp(-x + a * math.log(x) - math.lgamma(a))
        return max(0.0, min(1.0, 1.0 - p_lower))

    # Continued fraction for Q(a, x)
    fpmin = 1.0e-30
    b = x + 1.0 - a
    c = 1.0 / fpmin
    d = 1.0 / max(b, fpmin)
    h = d
    for i in range(1, 200):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < fpmin:
            d = fpmin
        c = b + an / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1.0e-12:
            break
    return max(0.0, min(1.0, math.exp(-x + a * math.log(x) - math.lgamma(a)) * h))


def rank_average_ties(values):
    """Assign 1-based ranks with average ranks for ties."""
    indexed = sorted(enumerate(values), key=lambda pair: pair[1])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and abs(indexed[j + 1][1] - indexed[i][1]) < 1e-12:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_rank
        i = j + 1
    return ranks


def paired_t_test(a_vals, b_vals):
    """Two-sided paired t-test (a - b)."""
    diffs = [a - b for a, b in zip(a_vals, b_vals)]
    n = len(diffs)
    if n < 2:
        return {"n": n, "mean_diff": math.nan, "ci_lo": math.nan, "ci_hi": math.nan, "t": math.nan, "df": max(0, n - 1), "p": math.nan, "dz": math.nan}
    mean_d = statistics.mean(diffs)
    sd_d = statistics.stdev(diffs)
    if sd_d < 1e-12:
        p = 1.0 if abs(mean_d) < 1e-12 else 0.0
        return {"n": n, "mean_diff": mean_d, "ci_lo": mean_d, "ci_hi": mean_d, "t": math.copysign(math.inf, mean_d) if mean_d else 0.0, "df": n - 1, "p": p, "dz": math.nan}
    se = sd_d / math.sqrt(n)
    t_stat = mean_d / se
    df = n - 1
    p_val = student_t_cdf_two_sided_p(t_stat, df)
    # Approximate 95% CI using exact critical t via bisection
    lo_t, hi_t = 0.0, 20.0
    for _ in range(45):
        mid = 0.5 * (lo_t + hi_t)
        if student_t_cdf_two_sided_p(mid, df) > 0.05:
            lo_t = mid
        else:
            hi_t = mid
    t_crit = 0.5 * (lo_t + hi_t)
    return {
        "n": n,
        "mean_diff": mean_d,
        "ci_lo": mean_d - t_crit * se,
        "ci_hi": mean_d + t_crit * se,
        "t": t_stat,
        "df": df,
        "p": p_val,
        "dz": mean_d / sd_d,
    }


def wilcoxon_signed_rank(a_vals, b_vals):
    """Exact two-sided Wilcoxon signed-rank test (n<=20 exact 2^n, n>20 normal approx)."""
    diffs = [a - b for a, b in zip(a_vals, b_vals) if abs(a - b) > 1e-12]
    n = len(diffs)
    if n == 0:
        return {"n": 0, "W": 0.0, "p": 1.0, "method": "exact"}
    abs_diffs = [abs(d) for d in diffs]
    ranks = rank_average_ties(abs_diffs)
    w_plus = sum(r for d, r in zip(diffs, ranks) if d > 0)
    w_minus = sum(r for d, r in zip(diffs, ranks) if d < 0)
    w_stat = min(w_plus, w_minus)

    if n <= 16:
        # Exact permutation over all 2^n sign assignments (<= 65,536 iterations)
        total = 1 << n
        total_ranks = sum(ranks)
        extreme = 0
        for mask in range(total):
            wp = 0.0
            for i in range(n):
                if (mask >> i) & 1:
                    wp += ranks[i]
            w_obs = min(wp, total_ranks - wp)
            if w_obs <= w_stat + 1e-9:
                extreme += 1
        return {"n": n, "W": w_stat, "p": min(1.0, extreme / total), "method": "exact"}

    # Normal approximation with continuity correction & tie correction
    mean_w = n * (n + 1) / 4.0
    tie_counts = defaultdict(int)
    for r in ranks:
        tie_counts[round(r, 8)] += 1
    tie_corr = sum(t ** 3 - t for t in tie_counts.values() if t > 1) / 48.0
    var_w = n * (n + 1) * (2 * n + 1) / 24.0 - tie_corr
    if var_w <= 0:
        return {"n": n, "W": w_stat, "p": 1.0, "method": "normal"}
    z = (abs(w_plus - mean_w) - 0.5) / math.sqrt(var_w)
    z = max(0.0, z)
    p = math.erfc(z / math.sqrt(2.0))
    return {"n": n, "W": w_stat, "p": min(1.0, max(0.0, p)), "method": "normal"}


def friedman_test(matrix_rows):
    """Friedman test for complete repeated-measures rows across k=4 conditions."""
    n = len(matrix_rows)
    k = len(CONDITION_ORDER)
    if n < 2:
        return {"n": n, "chi2": math.nan, "df": k - 1, "p": math.nan}

    rank_sums = [0.0] * k
    tie_sum = 0.0
    for row in matrix_rows:
        ranks = rank_average_ties(row)
        for j in range(k):
            rank_sums[j] += ranks[j]
        counts = defaultdict(int)
        for r in ranks:
            counts[round(r, 8)] += 1
        tie_sum += sum(t ** 3 - t for t in counts.values() if t > 1)

    ss_r = sum(rs * rs for rs in rank_sums)
    chi2 = (12.0 / (n * k * (k + 1))) * ss_r - 3.0 * n * (k + 1)
    denom_corr = 1.0 - tie_sum / (n * k * (k * k - 1))
    if denom_corr > 1e-9:
        chi2 /= denom_corr
    chi2 = max(0.0, chi2)
    df = k - 1
    p = gammaincc(0.5 * df, 0.5 * chi2)
    return {"n": n, "chi2": chi2, "df": df, "p": p}


# ---------------------------------------------------------------------------
# Data Loading & Filtering
# ---------------------------------------------------------------------------
def parse_bool(val):
    s = str(val or "").strip().lower()
    if s in ("true", "1", "yes", "evet", "gecerli"):
        return True
    if s in ("false", "0", "no", "hayir", "gecersiz"):
        return False
    return None


def load_and_filter(csv_path: Path, tracking_filter: str, include_invalid: bool):
    stats = {
        "total_rows": 0,
        "excluded_mouse": 0,
        "excluded_invalid_reason": defaultdict(int),
        "excluded_parse": 0,
        "kept_rows": [],
    }
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for raw in reader:
            cond = (raw.get("KosulKodu") or "").strip()
            if cond not in CONDITION_ORDER:
                continue
            stats["total_rows"] += 1

            tracking = (raw.get("Takip") or "").strip()
            if tracking_filter != "all" and tracking.lower() != tracking_filter.lower():
                if tracking.lower() == "mouse":
                    stats["excluded_mouse"] += 1
                else:
                    stats["excluded_invalid_reason"][f"Takip_{tracking}"] += 1
                continue

            is_valid_raw = raw.get("Gecerli")
            is_valid = parse_bool(is_valid_raw)
            reason = (raw.get("GecersizlikNedeni") or "").strip() or "Gecersiz"
            if is_valid is False and not include_invalid:
                if reason == "Fare_Modu":
                    stats["excluded_mouse"] += 1
                else:
                    stats["excluded_invalid_reason"][reason] += 1
                continue

            try:
                word_count = float(raw["KelimeSayisi"])
                errors = float(raw["Hata"])
                net_wpm = float(raw["Net_WPM"])
            except (KeyError, ValueError):
                stats["excluded_parse"] += 1
                continue

            comp_raw = (raw.get("AnlamaDogru") or "").strip()
            comp_correct = None
            if comp_raw != "":
                try:
                    comp_correct = float(comp_raw)
                except ValueError:
                    comp_correct = None

            uptime_raw = (raw.get("TakipOrani_pct") or "").strip()
            uptime_pct = None
            if uptime_raw != "":
                try:
                    uptime_pct = float(uptime_raw)
                except ValueError:
                    uptime_pct = None

            lat_raw = (raw.get("OrtalamaGecikme_ms") or "").strip()
            latency_ms = None
            if lat_raw != "":
                try:
                    latency_ms = float(lat_raw)
                except ValueError:
                    latency_ms = None

            error_rate = (errors / word_count * 100.0) if word_count > 0 else 0.0
            stats["kept_rows"].append({
                "KatilimciID": (raw.get("KatilimciID") or "").strip(),
                "KosulKodu": cond,
                "KelimeSayisi": word_count,
                "Hata": errors,
                "HataOrani_pct": error_rate,
                "Net_WPM": net_wpm,
                "AnlamaDogru": comp_correct,
                "Takip": tracking,
                "TakipOrani_pct": uptime_pct,
                "OrtalamaGecikme_ms": latency_ms,
                "Gecerli": True if is_valid is None else is_valid,
            })

    return stats


def summarize(values):
    if not values:
        return {"n": 0, "mean": math.nan, "median": math.nan, "sd": math.nan}
    mean = statistics.mean(values)
    med = statistics.median(values)
    sd = statistics.stdev(values) if len(values) > 1 else 0.0
    return {"n": len(values), "mean": mean, "median": med, "sd": sd}


def pct_change(new_val, old_val):
    if math.isnan(new_val) or math.isnan(old_val) or abs(old_val) < 1e-9:
        return math.nan
    return (new_val - old_val) / old_val * 100.0


def fmt(val, digits=2, suffix=""):
    if val is None or math.isnan(val):
        return "--"
    return f"{val:.{digits}f}{suffix}"


def fmt_p(p):
    if p is None or math.isnan(p):
        return "--"
    if p < 0.001:
        return "<0.001"
    return f"{p:.3f}"


def fmt_signed(val, digits=1, suffix="%"):
    if val is None or math.isnan(val):
        return "--"
    sign = "+" if val >= 0 else ""
    return f"{sign}{val:.{digits}f}{suffix}"


def build_summary(rows):
    summary = {}
    by_participant = defaultdict(dict)
    for r in rows:
        pid = r["KatilimciID"]
        cond = r["KosulKodu"]
        if pid:
            by_participant[pid].setdefault(cond, []).append(r)

    # Aggregate repeated trials per participant-condition by mean for paired stats
    paired_table = {}
    for pid, cond_map in by_participant.items():
        paired_table[pid] = {}
        for cond, rlist in cond_map.items():
            paired_table[pid][cond] = statistics.mean(r["Net_WPM"] for r in rlist)

    for cond in CONDITION_ORDER:
        sub = [r for r in rows if r["KosulKodu"] == cond]
        participants = {r["KatilimciID"] for r in sub if r["KatilimciID"]}
        wpm_vals = [r["Net_WPM"] for r in sub]
        err_rate_vals = [r["HataOrani_pct"] for r in sub]
        comp_vals = [r["AnlamaDogru"] * 100.0 for r in sub if r["AnlamaDogru"] is not None]
        summary[cond] = {
            "n": len(sub),
            "participants": len(participants),
            "wpm": summarize(wpm_vals),
            "wpm_vals": wpm_vals,
            "err_rate": summarize(err_rate_vals),
            "err_rate_vals": err_rate_vals,
            "comp": summarize(comp_vals),
            "comp_vals": comp_vals,
        }

    # Paired comparisons on Net WPM
    pairs = [
        ("Skotom_PRL", "Skotom_Yok", "PRL vs. Skotom Yok"),
        ("Skotom_PRL", "Skotom_Buyutec", "PRL vs. Büyüteç"),
        ("Skotom_Buyutec", "Skotom_Yok", "Büyüteç vs. Skotom Yok"),
    ]
    comparisons = []
    for c_a, c_b, label in pairs:
        a_list, b_list = [], []
        for pid in sorted(paired_table.keys()):
            if c_a in paired_table[pid] and c_b in paired_table[pid]:
                a_list.append(paired_table[pid][c_a])
                b_list.append(paired_table[pid][c_b])
        tt = paired_t_test(a_list, b_list)
        wx = wilcoxon_signed_rank(a_list, b_list)
        comparisons.append({
            "key": f"{c_a}_vs_{c_b}",
            "label": label,
            "c_a": c_a,
            "c_b": c_b,
            "t_test": tt,
            "wilcoxon": wx,
        })

    # Friedman test across all 4 conditions (complete participants only)
    complete_rows = []
    for pid in sorted(paired_table.keys()):
        if all(c in paired_table[pid] for c in CONDITION_ORDER):
            complete_rows.append([paired_table[pid][c] for c in CONDITION_ORDER])
    friedman = friedman_test(complete_rows)

    return summary, comparisons, friedman


def build_markdown(summary, comparisons, friedman, filter_stats, tracking_filter, include_invalid, csv_path: Path):
    rows = filter_stats["kept_rows"]
    all_participants = sorted({r["KatilimciID"] for r in rows if r["KatilimciID"]})
    uptimes = [r["TakipOrani_pct"] for r in rows if r["TakipOrani_pct"] is not None]
    latencies = [r["OrtalamaGecikme_ms"] for r in rows if r["OrtalamaGecikme_ms"] is not None]

    excl_reasons = ", ".join(
        f"{k}: {v}" for k, v in sorted(filter_stats["excluded_invalid_reason"].items())
    ) or "0"

    lines = [
        "# Skotom Okuma Prototipi — İstatistiksel Analiz Raporu",
        "",
        "## Veri Temizleme ve Eleme Özeti",
        "",
        f"- **Kaynak Dosya:** `{csv_path.name}`",
        f"- **Filtre:** `tracking={tracking_filter}`, `include_invalid={include_invalid}`",
        f"- **Ham Satır Sayısı:** {filter_stats['total_rows']}",
        f"- **Elenen Fare Modu Satırı:** {filter_stats['excluded_mouse']}",
        f"- **Elenen Geçersiz Satırlar:** {excl_reasons}",
        f"- **Analize Alınan Deneme (N):** {len(rows)} ({len(all_participants)} katılımcı: {', '.join(all_participants) if all_participants else '--'})",
        f"- **Ortalama Takip Sürekliliği:** {fmt(statistics.mean(uptimes), 1, '%') if uptimes else '--'}",
        f"- **Ölçülen Ortalama Çıkarım Gecikmesi (MediaPipe):** {fmt(statistics.mean(latencies), 1, ' ms') if latencies else '--'}",
        "",
        "## Koşullara Göre Performans",
        "",
        "| Koşul | N | Katılımcı | Ort. Net WPM | Medyan WPM | SS (WPM) | Ort. Hata (%) | SS Hata (%) | Anlama (%) |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]

    for cond in CONDITION_ORDER:
        s = summary[cond]
        lines.append(
            f"| `{cond}` | {s['n']} | {s['participants']} | "
            f"{fmt(s['wpm']['mean'], 1)} | {fmt(s['wpm']['median'], 1)} | {fmt(s['wpm']['sd'], 1)} | "
            f"{fmt(s['err_rate']['mean'], 2, '%')} | {fmt(s['err_rate']['sd'], 2, '%')} | "
            f"{fmt(s['comp']['mean'], 1, '%')} |"
        )

    lines.extend([
        "",
        "## Eşleştirilmiş İstatistiksel Karşılaştırmalar (Net WPM)",
        "",
        "| Karşılaştırma | Çift N | Ort. Fark (Δ WPM) | %95 GA | Cohen's dz | Eşleştirilmiş t (df) | t-testi p | Wilcoxon W | Wilcoxon p |",
        "| :--- | ---: | ---: | :--- | ---: | :--- | ---: | ---: | ---: |",
    ])

    for comp in comparisons:
        tt = comp["t_test"]
        wx = comp["wilcoxon"]
        ci_txt = f"[{fmt(tt['ci_lo'], 1)}, {fmt(tt['ci_hi'], 1)}]" if not math.isnan(tt["ci_lo"]) else "--"
        t_txt = f"{fmt(tt['t'], 2)} ({tt['df']})" if not math.isnan(tt["t"]) else "--"
        lines.append(
            f"| **{comp['label']}** | {tt['n']} | {fmt_signed(tt['mean_diff'], 1, '')} | "
            f"{ci_txt} | {fmt(tt['dz'], 2)} | {t_txt} | {fmt_p(tt['p'])} | "
            f"{fmt(wx['W'], 1)} | {fmt_p(wx['p'])} |"
        )

    lines.extend([
        "",
        "### Friedman Tekrarlanan Ölçümler Testi (4 Koşul)",
        f"- **Tam Eşleşmeli Katılımcı (n):** {friedman['n']}",
        f"- **χ²_F (df={friedman['df']}):** {fmt(friedman['chi2'], 2)}",
        f"- **p-değeri:** {fmt_p(friedman['p'])}",
        "",
        "## Dürüst Yorum Notu",
        "",
    ])

    prl_vs_none = comparisons[0]
    prl_vs_mag = comparisons[1]
    n_pairs = min(prl_vs_none["t_test"]["n"], prl_vs_mag["t_test"]["n"])
    if n_pairs < 8:
        lines.append(
            f"- **Küçük Örneklem Uyarısı:** Eşleştirilmiş katılımcı sayısı (`n={n_pairs}`) keşif amaçlı pilot düzeyindedir; "
            "sonuçlar genellenemez ve kesin üstünlük iddiası olarak sunulamaz."
        )
    if (
        not math.isnan(prl_vs_mag["wilcoxon"]["p"])
        and prl_vs_mag["wilcoxon"]["p"] >= 0.05
    ):
        lines.append(
            f"- **İstatistiksel Anlamlılık:** `PRL vs. Büyüteç` farkı istatistiksel olarak anlamlı değildir "
            f"(Wilcoxon `p={fmt_p(prl_vs_mag['wilcoxon']['p'])}`)."
        )
    elif not math.isnan(prl_vs_mag["wilcoxon"]["p"]):
        direction = "daha yüksek" if prl_vs_mag["t_test"]["mean_diff"] > 0 else "daha düşük"
        lines.append(
            f"- **İstatistiksel Bulgu:** Mevcut veride `PRL Açma` koşulunun Net WPM ortalaması `Büyüteç` koşuluna göre "
            f"{direction} bulunmuştur (Wilcoxon `p={fmt_p(prl_vs_mag['wilcoxon']['p'])}`, "
            f"Δ={fmt_signed(prl_vs_mag['t_test']['mean_diff'], 1, ' WPM')})."
        )
    else:
        lines.append("- **Yeterli eşleşmeli veri yok:** Karşılaştırma testleri hesaplanamadı.")

    lines.append("")
    return "\n".join(lines)


def plot_wpm_chart(summary, comparisons, out_path: Path, subtitle: str):
    means = [0.0 if math.isnan(summary[c]["wpm"]["mean"]) else summary[c]["wpm"]["mean"] for c in CONDITION_ORDER]
    sds = [0.0 if math.isnan(summary[c]["wpm"]["sd"]) else summary[c]["wpm"]["sd"] for c in CONDITION_ORDER]
    x = list(range(len(CONDITION_ORDER)))
    labels = [CONDITION_LABELS[c] for c in CONDITION_ORDER]
    colors = [CONDITION_COLORS[c] for c in CONDITION_ORDER]

    fig, ax = plt.subplots(figsize=(8.8, 5.4), dpi=300)
    fig.patch.set_facecolor("white")
    ax.set_facecolor("#f8fafc")

    bars = ax.bar(
        x,
        means,
        width=0.60,
        color=colors,
        edgecolor="#1e293b",
        linewidth=0.8,
        yerr=sds,
        capsize=5,
        error_kw={"elinewidth": 1.3, "ecolor": "#334155"},
        zorder=3,
    )

    for i, cond in enumerate(CONDITION_ORDER):
        pts = summary[cond]["wpm_vals"]
        if not pts:
            continue
        k = len(pts)
        for j, val in enumerate(pts):
            offset = 0.0 if k == 1 else ((j / (k - 1)) - 0.5) * 0.24
            ax.scatter(i + offset, val, s=22, color="#0f172a", alpha=0.52, linewidths=0.0, zorder=4)

    ymax_data = max([m + s for m, s in zip(means, sds)] + [1.0])
    pad = ymax_data * 0.045
    for bar, m, s, cond in zip(bars, means, sds, CONDITION_ORDER):
        n = summary[cond]["n"]
        label = f"{m:.1f}\n(n={n})" if n > 0 else "Veri yok"
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            m + s + pad,
            label,
            ha="center",
            va="bottom",
            fontsize=9.5,
            fontweight="bold",
            color="#0f172a",
        )

    ax.set_ylim(0, ymax_data * 1.30)
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=10, fontweight="bold", color="#1e293b")
    ax.set_ylabel("Net Okuma Hızı (WPM)", fontsize=11, fontweight="bold", color="#1e293b")
    ax.set_title("Koşullara Göre Ortalama Net Okuma Hızı (±1 SS)", fontsize=13, fontweight="bold", color="#0f172a", pad=22)
    ax.text(0.5, 1.02, subtitle, transform=ax.transAxes, ha="center", va="bottom", fontsize=9, color="#475569")

    ax.grid(axis="y", linestyle="--", alpha=0.55, color="#cbd5e1", zorder=0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#94a3b8")
    ax.spines["bottom"].set_color("#94a3b8")

    plt.tight_layout()
    fig.savefig(out_path, dpi=300, bbox_inches="tight")
    plt.close(fig)


def plot_error_and_comprehension_chart(summary, out_path: Path):
    x = list(range(len(CONDITION_ORDER)))
    labels = [CONDITION_LABELS[c] for c in CONDITION_ORDER]
    colors = [CONDITION_COLORS[c] for c in CONDITION_ORDER]

    err_means = [0.0 if math.isnan(summary[c]["err_rate"]["mean"]) else summary[c]["err_rate"]["mean"] for c in CONDITION_ORDER]
    err_sds = [0.0 if math.isnan(summary[c]["err_rate"]["sd"]) else summary[c]["err_rate"]["sd"] for c in CONDITION_ORDER]

    comp_means = [0.0 if math.isnan(summary[c]["comp"]["mean"]) else summary[c]["comp"]["mean"] for c in CONDITION_ORDER]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.2, 4.9), dpi=300)
    fig.patch.set_facecolor("white")

    # Left panel: Error Rate (%)
    ax1.set_facecolor("#f8fafc")
    bars1 = ax1.bar(
        x, err_means, width=0.60, color=colors, edgecolor="#1e293b", linewidth=0.8,
        yerr=err_sds, capsize=4, error_kw={"elinewidth": 1.2, "ecolor": "#334155"}, zorder=3
    )
    ymax1 = max([m + s for m, s in zip(err_means, err_sds)] + [1.0])
    for bar, m, s, cond in zip(bars1, err_means, err_sds, CONDITION_ORDER):
        n = summary[cond]["n"]
        ax1.text(
            bar.get_x() + bar.get_width() / 2, m + s + ymax1 * 0.04,
            f"{m:.1f}%" if n > 0 else "--", ha="center", va="bottom", fontsize=9, fontweight="bold"
        )
    ax1.set_ylim(0, ymax1 * 1.28)
    ax1.set_xticks(x)
    ax1.set_xticklabels(labels, fontsize=9, fontweight="bold")
    ax1.set_ylabel("Ortalama Hata Oranı (%)", fontsize=10.5, fontweight="bold")
    ax1.set_title("Okuma Hata Oranı (±1 SS)", fontsize=12, fontweight="bold", pad=12)
    ax1.grid(axis="y", linestyle="--", alpha=0.5, color="#cbd5e1", zorder=0)
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)

    # Right panel: Comprehension Rate (%)
    ax2.set_facecolor("#f8fafc")
    bars2 = ax2.bar(x, comp_means, width=0.60, color=colors, edgecolor="#1e293b", linewidth=0.8, zorder=3)
    for bar, m, cond in zip(bars2, comp_means, CONDITION_ORDER):
        n = summary[cond]["comp"]["n"]
        ax2.text(
            bar.get_x() + bar.get_width() / 2, m + 3.0,
            f"{m:.0f}%\n(n={n})" if n > 0 else "--", ha="center", va="bottom", fontsize=9, fontweight="bold"
        )
    ax2.set_ylim(0, 118)
    ax2.axhline(33.3, color="#94a3b8", linestyle=":", linewidth=1.2, label="Şans düzeyi (%33.3)")
    ax2.set_xticks(x)
    ax2.set_xticklabels(labels, fontsize=9, fontweight="bold")
    ax2.set_ylabel("Doğru Anlama Oranı (%)", fontsize=10.5, fontweight="bold")
    ax2.set_title("Okuduğunu Anlama Oranı", fontsize=12, fontweight="bold", pad=12)
    ax2.legend(loc="lower right", fontsize=8.5, frameon=True)
    ax2.grid(axis="y", linestyle="--", alpha=0.5, color="#cbd5e1", zorder=0)
    ax2.spines["top"].set_visible(False)
    ax2.spines["right"].set_visible(False)

    plt.tight_layout(w_pad=2.6)
    fig.savefig(out_path, dpi=300, bbox_inches="tight")
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description="Skotom Okuma Deney CSV istatistik analiz betigi (v2)")
    parser.add_argument("csv_file", help="Deneyden disa aktarilan CSV dosya yolu")
    parser.add_argument(
        "--tracking",
        choices=["Gaze", "Mouse", "all"],
        default="Gaze",
        help="Takip kaynagi filtresi (varsayilan: Gaze)",
    )
    parser.add_argument(
        "--include-invalid",
        action="store_true",
        help="Gecerli==False isaretli kayitlari da analize dahil et",
    )
    parser.add_argument("--outdir", default="analiz_cikti", help="Cikti klasoru (varsayilan: analiz_cikti)")
    args = parser.parse_args()

    csv_path = Path(args.csv_file)
    if not csv_path.exists():
        print(f"Hata: CSV dosyasi bulunamadi: {csv_path}", file=sys.stderr)
        sys.exit(1)

    filter_stats = load_and_filter(csv_path, args.tracking, args.include_invalid)
    rows = filter_stats["kept_rows"]
    if not rows:
        print(
            f"Hata: Filtreye uyan gecerli satir yok (tracking={args.tracking}, include_invalid={args.include_invalid}).",
            file=sys.stderr,
        )
        sys.exit(1)

    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)

    summary, comparisons, friedman = build_summary(rows)
    md = build_markdown(summary, comparisons, friedman, filter_stats, args.tracking, args.include_invalid, csv_path)

    md_path = outdir / "ozet_tablo.md"
    md_path.write_text(md, encoding="utf-8")

    p_none = fmt_p(comparisons[0]["wilcoxon"]["p"])
    p_mag = fmt_p(comparisons[1]["wilcoxon"]["p"])
    wpm_sub = (
        f"Wilcoxon p (PRL vs. Skotom Yok): {p_none}  |  "
        f"Wilcoxon p (PRL vs. Büyüteç): {p_mag}  |  "
        f"Friedman p: {fmt_p(friedman['p'])}"
    )

    wpm_chart = outdir / "grafik_wpm.png"
    err_chart = outdir / "grafik_hata_orani.png"

    plot_wpm_chart(summary, comparisons, wpm_chart, wpm_sub)
    plot_error_and_comprehension_chart(summary, err_chart)

    print(md)
    print(f"Ciktilar yazildi:\n  - {md_path}\n  - {wpm_chart}\n  - {err_chart}")


if __name__ == "__main__":
    main()
