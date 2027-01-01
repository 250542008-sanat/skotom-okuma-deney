# Merkezi Görme Kaybı (Skotom) Okuma Yardımı — Araştırma Prototipi

Bu depo, merkezi görme kaybı (skotom / makula dejenerasyonu simülasyonu) için geliştirilen **iki aşamalı** web tabanlı okuma araştırması prototipini, **olumsuz fizibilite ölçüm verisini** ve **bilinen tüm eksikleri/açıkları** hiçbir abartı olmadan şeffaf biçimde içerir.

> **Önemli Uyarı:** Bu proje klinik bir tıbbi cihaz değildir ve hiçbir gerçek hasta üzerinde test edilmemiştir. Depoda şu an **Faz 1'e ait 20 adet gerçek kalibrasyon ölçümü** (10× MediaPipe RGB + 10× ticari Eyeware Beam SDK) bulunmaktadır; **Faz 2 için henüz katılımcı okuma verisi (N = 0)** toplanmamıştır.

---

## 1. Proje Geçmişi ve Stratejik Pivotlar

| Aşama | Yaklaşım | Sonuç / Neden Bırakıldı? |
| :--- | :--- | :--- |
| **Ön Deneme (Terk Edildi)** | Pasif telefon VR kutusu (Piranha 5502 + iPhone 13) + sabit ekran bükme | Ucuz VR merceği düşük açısal çözünürlük (~14 PPD) sınırı; sabit yapay kör nokta göz hareketini izlemediği için deneysel geçersizlik; radyal kemer bükmenin harfleri parçalaması. |
| **Faz 1 (Arşiv & Ölçümle Elendi)** | Sabit PC/MacBook ekranında RGB göz takibi: MediaPipe `FaceLandmarker` + ticari Eyeware Beam SDK 2.3.0 (`/`) | Hız yeterliydi (`14.8–19.6 ms`, `60 FPS`), ancak doğrulama hatası her iki motorda da skotom yarıçapına göre çok yüksekti: **MediaPipe `0/10`** (`253.7 ± 171.1 px`), **Beam SDK `0/10`** (`290.0 ± 77.8 px`). |
| **Faz 2 (Güncel Aktif Platform)** | Göz takibi gerektirmeyen **Sabit Fiksasyonlu Eksantrik (`5°` PRL) Okuma Karşılaştırma Platformu** (`/eksantrik/`) | `0 px` takip hatası; ek donanım olmadan `Statik`, `RSVP` ve `Yatay Kayan Şerit` yöntemlerini okuma hızı ve metin içi anlamayla karşılaştırmaya hazır. **Henüz katılımcı verisi toplanmadı.** |

---

## 2. Faz 1 — RGB Web Kamerasıyla Göz Takibi (Olumsuz Fizibilite Bulgusu)

Kök dizindeki (`index.html`, `gaze.js`, `shader.js`, `app.js`, `passages.js`, `analyze.py`) uygulama arşiv olarak korunmuştur:

- **Göz takibi (`gaze.js`):** MediaPipe `FaceLandmarker` (478 nokta + iris; `468` sağ iris, `473` sol iris — en yakın göz merkeziyle otomatik doğrulamalı), 7 boyutlu sade binoküler iris + üst göz kapağı vektörü (`[1, gx, gy, gx², gy², gx·gy, eyelidY]`), **9 noktalı Ridge Regression** (`lambda = 0.003`), **4 noktalı bağımsız doğrulama** (kabul eşiği: `hata ≤ 0.65 × skotomYaricap_px`), göz kırpma (EAR) kilidi ve **One-Euro Filter**.
  - *Düzeltilen kritik hata:* İlk sürümlerde `468`/`473` iris indeksleri ters eşleşmiş ve 18 değişkenli model 9 noktada aşırı uyum yapıyordu. Bu iki hata düzeltildikten sonra aşağıdaki temiz 10× test alındı.
- **Görüntü işleme (`shader.js`):** İlk kemer bükme (pixel warping) yaklaşımı harfleri dalgalandırıp sildiği için tamamen kaldırıldı; 2× supersampled doku atlası üzerinde **1:1 rijit satır (`Üst`/`Alt`) ve kelime (`Sol`/`Sağ`) açma** ile `2.0x` büyütece geçildi.

### Gerçek 20× Kalibrasyon Test Sonucu (Açık Kod vs. Ticari SDK)
Kaynak dosyalar:
- MediaPipe RGB: [`eksantrik/faz1_kamera_kalibrasyon_10x.csv`](eksantrik/faz1_kamera_kalibrasyon_10x.csv)
- Eyeware Beam SDK 2.3.0: [`eksantrik/faz1_beam_kalibrasyon_10x.csv`](eksantrik/faz1_beam_kalibrasyon_10x.csv) (`beam_bridge.py` yerel SSE köprüsüyle)

Koşullar: `1470 × 835`, kabul eşiği `≤ 0.65 × R`, her denemede otur-kalk tekrarıyla seçilmemiş 10'ar ardışık deneme.

| Sistem | Kamera / Akış | Eşik (`≤%65 R`) | Geçme | Ort. Hata (± SS) | Medyan Hata | En İyi / En Kötü | Gecikme |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **MediaPipe + Ridge** | MacBook RGB (480p@30, GPU) | `≤ 57.1 px` | **`0 / 10`** | **`253.7 ± 171.1 px`** | **`214.8 px`** | `66.9 / 561.9 px` | `14.8 ms` |
| **Eyeware Beam SDK 2.3.0** | iPhone Continuity RGB (720p@60) | `≤ 54.3 px` | **`0 / 10`** | **`290.0 ± 77.8 px`** | **`263.2 px`** | `193.9 / 463.3 px` | `19.6 ms` |

*Not:* Beam SDK'nın `ScreenGeometry` aralığı (`0..1469 × 0..955`) doğrudan sorgulanıp koordinat/ölçek hatası olmadığı doğrulandı. macOS Continuity Camera, iPhone'un kızılötesi TrueDepth sensörünü değil arka RGB kamerasını aktardığı için ticari bir motor bile aynı fiziksel duvara (`200–300 px`) çarptı.

**Neden elendi?** Çıkarım hızı sorun değildir (`14.8–19.6 ms`, `60 FPS`). Sorun optiktir: standart RGB kamerada iris ekranın bir ucundan diğerine sadece birkaç kamera pikseli oynar ve küçük oturma/baş kaymaları `100–500 px` sapmaya yol açar.

### Neden IR Göz Takip Cihazına Geçilmedi?
| Cihaz | Hassasiyet / Hız | Yaklaşık Fiyat | macOS | Veri / Araştırma Lisansı |
| :--- | :--- | :--- | :--- | :--- |
| Tobii Eye Tracker 5 | ~`0.5°–1.0°` / ~33 Hz | ~\$230–\$250 | ❌ (Windows) | ❌ EULA araştırma amaçlı ham veri kaydını yasaklar |
| Gazepoint GP3 / GP3-HD | `0.5°–1.0°` / 60 Hz | ~\$500–\$1.000+ | ⚠️ Windows odaklı | ✅ Araştırma & CSV serbest |
| Pupil Core (Pupil Labs) | ~`0.6°` / 200 Hz | ~€2.400–€3.400+ | ✅ Yerel | ✅ Açık kaynak (MIT) |

Erişilebilir bir araçta yüksek donanım maliyeti kullanıcıların çoğunu dışarıda bıraktığı için **Faz 2**'de sıfır donanım maliyetli yaklaşıma geçildi.

---

## 3. Faz 2 — Sabit Fiksasyonlu Eksantrik (PRL) Okuma Platformu (`eksantrik/`)

**Araştırma sorusu:** *"Merkezi görmesini kullanamayan (ekran ortasındaki `+` işaretine sabit bakan) sağlıklı gönüllüler, `5°` çevresel (PRL) alandaki metni **Statik**, **RSVP** veya **Yatay Kayan Şerit** yöntemlerinden hangisiyle daha hızlı ve daha doğru anlar?"*

- **3 Adil Eksantrik Koşul:**
  1. `Statik`: Merkez dışı (`Üst`/`Alt`, `5°`) büyütülmüş sabit paragraf.
  2. `RSVP`: Sabit PRL noktasında karakter uzunluğuna göre ağırlıklı, ORP vurgulu tek kelime akışı.
  3. `Kayan_Serit`: Sabit PRL bandında pürüzsüz yatay kayan satır (Times Square).
- **Ekran Açı Kalibrasyonu:** Standart kredi kartı (`8.56 cm`) ölçek çubuğu + izleme mesafesi (`55 cm`) ile `px/derece` ve `5°` kayma hesabı (`localStorage`'a kaydedilir).
- **7 Adımlı Dengeli Protokol:**
  - Adım 1: `Normal` (merkezi referans, `M7`) — başlangıç akış hızını otomatik `Normal × 0.65` (`90–160 WPM`) bandına ayarlar (`↑`/`↓` ile canlı ±15 WPM değişebilir).
  - Adım 2–7: 3 eksantrik koşul için 6 tam permütasyonlu dengeleme × 2 farklı metin (`M1–M6`, **95–98 kelime/metin**; yedek `M8`; alıştırma `P1`: 41, `P2`: 43).
- **Anlama Kontrolü:** Her metin için genel kültürle tahmin edilmesi zor, somut ayrıntı soran **3 adet 4 şıklı (%25 rastgele şans)** olgusal soru (24 soruda tam dengeli doğru şık dağılımı: `[6, 6, 6, 6]`).
- **Merkez Fiksasyon İkili Görevi:** Eksantrik modlarda merkezdeki `+` üzerinde rastgele aralıklarla (`3.6–6.0 sn`) kırmızı nokta yanar; katılımcı **`F`** tuşuna basar.
- **Kapatılan 3 Tekrar-Okuma Açığı:**
  1. Süre öncesi/sonrası metin `+` maskesiyle gizlenir.
  2. Katılımcı bazlı görülen metin hafızası (`eksantrik_prl_seen_v1`) sayfa yenileme ve oturum sıfırlamaya rağmen kalıcıdır.
  3. Alıştırma modu yalnızca `P1`/`P2` metinlerini açar ve deney tablosuna asla yazmaz.
- **İstatistik Betiği (`eksantrik/analyze.py`):** Yalnızca Python standart kütüphanesi + `matplotlib` ile eşleştirilmiş `t`-testi (`%95 GA`, `Cohen's dz`, kesin `p`), kesin **Wilcoxon işaretli sıra testi**, **Friedman testi**, `ozet_tablo.md` ve 300 DPI grafikler (`grafik_wpm.png`, `grafik_anlama_ve_hata.png`, `grafik_faz1_kalibrasyon.png`).

---

## 4. Bilinen Tüm Eksikler, Açıklar ve Sınırlar

Bu bölüm kasıtlı olarak eksiksiz yazılmıştır:

1. **Faz 2'de henüz katılımcı verisi yok (`N = 0`):** Yalnızca platform kurulu ve tarayıcıda işlevsel olarak sınandı; okuma hızı veya anlama yönünde hiçbir bulgu/üstünlük iddiası yoktur.
2. **Anlama soruları kör testten geçirilmedi:** `M1–M8` soruları metni hiç okumamış **3–5 kişiye** sorulup gerçek tahmin oranının `%25` civarında olduğu henüz doğrulanmadı.
3. **Klinik geçerlilik yoktur:** Sağlıklı gönüllülerde sabit `5°` eksantrik simülasyon, gerçek makula dejenerasyonu (AMD) hastalarının uzun süreli adaptasyon ve sabit olmayan PRL davranışını birebir temsil etmez.
4. **Kaçamak bakış kontrolünün sınırı:** Faz 2'deki `F` tuşu görevi (`3.6–6.0 sn` rastgele flaş) bir IR göz takip cihazı değildir; flaşlar arasında katılımcının metne kısa süreli kaçamak bakış atması tamamen engellenemez.
5. **Akış hızı yanlılığı riski:** `RSVP` ve `Kayan_Serit` Adım 1 (`Normal × 0.65`) hızıyla başlar; katılımcı `↑`/`↓` tuşlarıyla hızı uyarlamazsa zorlayıcı veya aşırı yavaş kalabilir.
6. **Faz 1 arşivindeki kalan açıklar:** Kök dizindeki eski Faz 1 (`app.js`) prototipinde `localStorage` kalıcı görülen-metin kilidi ve alıştırma izolasyonunun son sertleştirmeleri yalnızca **Faz 2 (`eksantrik/app.js`)** tarafına uygulanmıştır; Faz 1 sadece arşiv/kanıt amaçlıdır.
7. **Faz 2 istatistik betiği gerçek veriyle test edilmedi:** `eksantrik/analyze.py` şu an yalnızca Faz 1'in 10× CSV grafiği ve sözdizimiyle doğrulanmıştır; ilk gerçek Faz 2 CSV'si geldiğinde tekrar kontrol edilmelidir.
8. **Okunabilirlik indeksi eşitlemesi eksiktir:** `M1–M8` kelime sayıları (`95–98`) ve doğru şık dağılımı (`[6, 6, 6, 6]`) eşitlenmiştir; ancak hece/cümle karmaşıklığı (Ateşman/Çetinkaya-Uzun) indeksi henüz hesaplanıp eşitlenmemiştir.
9. **Yapay zekâ destekli geliştirme notu:** Prototip kodlarının önemli bölümü yapay zekâ asistanı desteğiyle yazılmış ve canlı tarayıcı/kamera testleriyle revize edilmiştir; sunumda her teknik karar bizzat savunulmalıdır.
10. **Kesinlikle kullanılmaması gereken doğrulanmamış iddialar:** Telefon VR'da 60 FPS, BlazeFace, C++/OpenCV, `<20 ms` uçtan uca gecikme, "saha testi / doğrulandı", "patentlenebilir", "içerik farkındalıklı motor", "200 milyonluk pazar".

---

## 5. Dosya Yapısı

```text
skotom-okuma-deney/
├── README.md                              # Bu belge (şeffaf teknik durum & açıklar)
├── .gitignore
├── index.html, style.css, app.js          # Faz 1: Web kamerası prototipi (arşiv)
├── gaze.js                                # Faz 1: MediaPipe + Ridge + One-Euro
├── shader.js                              # Faz 1: WebGL 1:1 rijit satır/kelime açma
├── passages.js                            # Faz 1: 6 kısa Türkçe metin (47–49 kelime)
├── analyze.py                             # Faz 1: İstatistik ve grafik betiği
└── eksantrik/                             # Faz 2: Aktif göz takipsiz PRL platformu
    ├── faz1_kamera_kalibrasyon_10x.csv    # Gerçek 0/10 Faz 1 kamera ölçüm verisi
    ├── index.html, style.css, app.js      # 7 adımlı deney arayüzü & kilitler
    ├── renderer.js                        # 60 FPS Canvas2D (Statik/RSVP/Kayan Şerit)
    ├── passages.js                        # P1–P2 + M1–M8 (95–98 kelime, 3×4 dengeli soru)
    └── analyze.py                         # Faz 2 + Faz 1 grafik/istatistik betiği
```

---

## 6. Yerel Çalıştırma

Derleme (build) adımı gerekmez:

```bash
cd skotom-okuma-deney
python3 -m http.server 8000 --bind 127.0.0.1
```

- **Faz 2 (Aktif Deney Platformu):** `http://127.0.0.1:8000/eksantrik/`
- **Faz 1 (Web Kamerası Arşivi):** `http://127.0.0.1:8000/`

### Analiz ve Grafikler

```bash
cd skotom-okuma-deney/eksantrik
# Yalnızca Faz 1 10x kamera kalibrasyon grafiği:
python3 analyze.py --phase1-calib faz1_kamera_kalibrasyon_10x.csv

# Faz 2 deney CSV'si + Faz 1 grafiği:
python3 analyze.py <eksantrik_prl_deney.csv> --phase1-calib faz1_kamera_kalibrasyon_10x.csv
```

---

## 7. Lisans / Durum

Bu depo yerel araştırma ve deneysel şeffaflık amacıyla yayımlanmıştır. Klinik kullanım için uygun değildir.
