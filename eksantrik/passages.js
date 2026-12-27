/**
 * passages.js (Faz 2 — Sabit Fiksasyonlu Eksantrik PRL Deneyi)
 *
 * - PRACTICE_PASSAGES (P1, P2): ~50 kelimelik alıştırma metinleri (deney dışı).
 * - PASSAGES (M1..M8): Her biri 95-105 kelimelik, genel kültürle tahmin edilemeyen
 *   somut yerel senaryolar ve metin başına 3 adet 4 şıklı (rastgele %25 şans)
 *   olgusal anlama sorusu.
 * - 3 eksantrik koşul (Statik, RSVP, Kayan_Serit) için 6 tam permütasyonlu
 *   dengeleme ve her koşulda 2 farklı metin (toplam ~200 kelime / 6 soru).
 */

export const PRACTICE_PASSAGES = [
  {
    id: 'P1',
    title: 'Alıştırma — Çay Bahçesi',
    text:
      'Köy meydanındaki küçük çay bahçesinde her sabah dokuzda beş masaya mavi örtü serilir. ' +
      'Demlenen çaylar ince cam bardak yerine beyaz porselen fincanlarda sunulur. ' +
      'Bahçenin doğu köşesindeki sarı saksıda fesleğen yetiştirilir ve çarşamba günleri öğleden sonra ' +
      'komşu fırından sıcak susamlı gevrek getirilir.',
    questions: [
      {
        question: 'Alıştırma metnine göre çay bahçesinde çaylar nasıl sunulur?',
        options: [
          'Karton bardaklarda',
          'Beyaz porselen fincanlarda',
          'İnce cam bardaklarda',
          'Bakır kupalarda',
        ],
        correctIndex: 1,
      },
      {
        question: 'Metne göre komşu fırından hangi gün sıcak gevrek getirilir?',
        options: ['Pazartesi', 'Cuma', 'Çarşamba', 'Pazar'],
        correctIndex: 2,
      },
    ],
  },
  {
    id: 'P2',
    title: 'Alıştırma — Bisiklet Atölyesi',
    text:
      'İstasyon sokağındaki bisiklet tamirhanesi yalnızca öğleden sonra on üç ile on dokuz arasında açıktır. ' +
      'Usta, fren ayarlarını kontrol etmeden önce lastik basıncını küçük pirinç pompayla ölçer. ' +
      'Dükkanın arka duvarındaki yeşil panoda yedek zincirler asılıdır ve öğrenciler için cuma günü ' +
      'ücretsiz yama atölyesi yapılır.',
    questions: [
      {
        question: 'Metne göre tamirhane saat kaçta açılmaktadır?',
        options: ['On üçte', 'Onda', 'Sekizde', 'On beşte'],
        correctIndex: 0,
      },
      {
        question: 'Metne göre yedek zincirler hangi renkteki panoda asılıdır?',
        options: ['Kırmızı', 'Sarı', 'Mavi', 'Yeşil'],
        correctIndex: 3,
      },
    ],
  },
];

export const PASSAGES = [
  {
    id: 'M1',
    title: 'Karaburun Tuz Deposu',
    text:
      'Karaburun sahilindeki eski taş tuz deposu, yedi kişilik bir ekip tarafından iki yıl boyunca seramik atölyesine dönüştürüldü. ' +
      'Yapının kuzeye bakan üç kemerli penceresi güneş ışığını dengeli biçimde içeri aldığından kurutma rafları doğrudan bu duvara yerleştirildi. ' +
      'Atölyede üretilen kaseler, fırına verilmeden önce kırk sekiz saat boyunca nem oranı düşük arka odada bekletilir. ' +
      'Haftada iki gün düzenlenen açık çalışmalara katılan ziyaretçiler, kendi seçtikleri kil karışımıyla fincan şekillendirebilir; bu çalışmalarda sadece yerel kırmızı kil kullanılır. ' +
      'Depoda saklanan eski ahşap tartı girişteki camlı bölmede sergilenmekte ve el yazılı tuzculuk defterleri her cumartesi saat on dörtte araştırmacılara gösterilmektedir. ' +
      'Katılım önceden telefonla bildirilir.',
    questions: [
      {
        question: 'Metne göre kurutma rafları deponun hangi duvarına yerleştirilmiştir?',
        options: [
          'Güneydeki geniş kapılı duvara',
          'Kuzeye bakan üç kemerli pencereli duvara',
          'Doğudaki yüksek bacalı duvara',
          'Batıdaki penceresiz taş duvara',
        ],
        correctIndex: 1,
      },
      {
        question: 'Üretilen kaseler fırına verilmeden önce arka odada kaç saat bekletilir?',
        options: ['On iki saat', 'Yirmi dört saat', 'Kırk sekiz saat', 'Yetmiş iki saat'],
        correctIndex: 2,
      },
      {
        question: 'El yazılı tuzculuk defterleri araştırmacılara hangi gün ve saatte gösterilir?',
        options: [
          'Cumartesi saat on dörtte',
          'Salı saat onda',
          'Perşembe saat on altıda',
          'Pazar saat on birde',
        ],
        correctIndex: 0,
      },
    ],
  },
  {
    id: 'M2',
    title: 'Bozcaada Gezici Kütüphane',
    text:
      'Bozcaada belediyesi, kış aylarında merkezden uzak bağ evlerinde yaşayan okurlara ulaşmak için mavi bir minibüsü gezici kütüphaneye dönüştürdü. ' +
      'Araç her salı sabahı saat dokuzda iskeleden hareket ederek önce güneydeki dört durağa, öğleden sonra ise rüzgar güllerine yakın üst bölgeye çıkıyor. ' +
      'Raflarda toplam bin dört yüz kitap bulunuyor ve bunların yaklaşık üçte biri çocuk öykülerinden oluşuyor. ' +
      'Minibüste ayrıca on iki sesli kitap yer alıyor. ' +
      'Okurlar ödünç aldıkları eserleri on dört gün içinde herhangi bir duraktan geri bırakabiliyor. ' +
      'Fırtına nedeniyle feribot seferleri iptal edildiğinde rota perşembeye erteleniyor ve duyuru sabah sekizde hoparlörden yapılıyor. ' +
      'Yaz aylarında seferler cuma günü yapılır.',
    questions: [
      {
        question: 'Metne göre gezici kütüphane aracı iskeleden hangi gün ve saatte hareket eder?',
        options: [
          'Pazartesi saat sekizde',
          'Çarşamba saat onda',
          'Salı saat dokuzda',
          'Cuma saat dokuz buçukta',
        ],
        correctIndex: 2,
      },
      {
        question: 'Metne göre minibüste toplam kaç kitap bulunmaktadır?',
        options: ['Sekiz yüz', 'Bin yüz', 'Bin altı yüz', 'Bin dört yüz'],
        correctIndex: 3,
      },
      {
        question: 'Feribot seferleri fırtına yüzünden iptal edildiğinde rota hangi güne ertelenir?',
        options: ['Perşembeye', 'Cumartesiye', 'Pazara', 'Pazartesiye'],
        correctIndex: 0,
      },
    ],
  },
  {
    id: 'M3',
    title: 'Eğirdir Taş İskele',
    text:
      'Eğirdir göl kıyısındaki eski taş iskele, altı ay süren çalışmayla on dört yerel usta tarafından onarıldı. ' +
      'Dalgalardan aşınan üçüncü kemerin altına göl çevresinden getirilen koyu renkli bazalt bloklar yerleştirildi. ' +
      'Ekipler, rüzgarın daha sakin olduğu sabah altıda çalışmaya başlayıp su seviyesi kırk santimetre düştüğünde temel taşlarını kontrol etti. ' +
      'İskelenin eski çam babaları sökülerek yerine daha dayanıklı meşe ağacından yeni babalar takıldı. ' +
      'Onarım boyunca küçük balıkçı sandalları batı ucundaki geçici ahşap rampaya yönlendirildi. ' +
      'Açılış günü göl kıyısına kurulan panoda ise iskeleye ait dokuz eski siyah beyaz fotoğraf ziyaretçilere sergilendi. ' +
      'Kıyıdaki yürüyüş yolu da aynı hafta yenilenerek taş korkuluklar sağlamlaştırıldı.',
    questions: [
      {
        question: 'Metne göre iskelenin hangi kemerinin altına yeni bazalt bloklar yerleştirildi?',
        options: ['Birinci kemerin', 'İkinci kemerin', 'Üçüncü kemerin', 'Beşinci kemerin'],
        correctIndex: 2,
      },
      {
        question: 'Eski çam babaların yerine hangi ağaçtan babalar takılmıştır?',
        options: ['Meşe ağacından', 'Ceviz ağacından', 'Sedir ağacından', 'Kavak ağacından'],
        correctIndex: 0,
      },
      {
        question: 'Onarım sırasında küçük sandallar nereye yönlendirilmiştir?',
        options: [
          'Kuzeydeki beton limana',
          'Doğu ucundaki taş kumsala',
          'Güneydeki kapalı hangara',
          'Batı ucundaki geçici ahşap rampaya',
        ],
        correctIndex: 3,
      },
    ],
  },
  {
    id: 'M4',
    title: 'Safranbolu Saat Atölyesi',
    text:
      'Safranbolu çarşısındaki dokuz metrekarelik saat tamir atölyesi, Nuri Bey’e dedesinden kalan eski bir ahşap kapının arkasında bulunuyor. ' +
      'Dükkanın iki yan duvarında sürekli çalışan otuz altı mekanik saat asılı ve her öğleden sonra ayarları tek tek gözden geçiriliyor. ' +
      'İnce pirinç dişliler söküldükten sonra kimyasal sıvı yerine az miktarda badem yağıyla temizleniyor. ' +
      'Tezgahın üstünde duran en eski duvar saati bin sekiz yüz seksen dört tarihini taşıyor. ' +
      'Atölyede çırak kabulü yalnızca eylül ayında başlıyor. ' +
      'Dükkan salı günleri tamamen kapalı tutuluyor ve çarşamba sabahları saat onda sadece eski cep saatleri teslim alınıyor. ' +
      'Teslim alınan saatlerin tamamı onarım öncesinde küçük etiketlerle numaralandırılır.',
    questions: [
      {
        question: 'Metne göre ince pirinç dişliler hangi malzemeyle temizlenmektedir?',
        options: ['Zeytinyağıyla', 'Badem yağıyla', 'Sıcak suyla', 'Alkolle'],
        correctIndex: 1,
      },
      {
        question: 'Tezgahın üstündeki en eski duvar saati hangi yılı taşımaktadır?',
        options: ['1876', '1892', '1884', '1904'],
        correctIndex: 2,
      },
      {
        question: 'Metne göre çarşamba sabahları saat onda hangi saatler teslim alınır?',
        options: [
          'Sadece duvar saatleri',
          'Sadece dijital kol saatleri',
          'Tüm masa saatleri',
          'Sadece eski cep saatleri',
        ],
        correctIndex: 3,
      },
    ],
  },
  {
    id: 'M5',
    title: 'Amasra Tekne Bakımı',
    text:
      'Amasra balıkçı kooperatifine kayıtlı yirmi iki ahşap tekne, her nisan ayının başında sırayla kıyıdaki kızaklara çekilir. ' +
      'Gövdedeki yıpranmış boya tabakası ısı tabancası kullanılmadan elle ince zımparayla kaldırılır. ' +
      'Temizlenen su altı bölümüne nemden korunması için iki kat şeffaf koruyucu vernik sürülür ve kuruma süresi boyunca güneşlik açılır. ' +
      'Motorlardaki lastik contalar arıza beklenmeden üç yılda bir yenilenmektedir. ' +
      'İskelede kullanılan mavi vinç en fazla sekiz tonluk tekneleri güvenle kaldırabiliyor. ' +
      'Kooperatifte bakım sırası kura çekilerek değil, her teknenin resmi liman kayıt numarasına göre baştan sona belirlenmektedir. ' +
      'Çalışmalar sırasında güvenlik amacıyla iskele çevresi şeritle kapatılır ve boyanan her tekne gün sonunda listeye işlenir.',
    questions: [
      {
        question: 'Metne göre teknelerin su altı bölümüne kaç kat koruyucu vernik sürülür?',
        options: ['İki kat', 'Bir kat', 'Üç kat', 'Dört kat'],
        correctIndex: 0,
      },
      {
        question: 'İskeledeki mavi vinç en fazla kaç tonluk tekneleri kaldırabilmektedir?',
        options: ['Beş ton', 'Altı ton', 'On iki ton', 'Sekiz ton'],
        correctIndex: 3,
      },
      {
        question: 'Metne göre kooperatifte bakım sırası nasıl belirlenir?',
        options: [
          'Her ay çekilen kurayla',
          'Liman kayıt numarasına göre',
          'Teknenin boya rengine göre',
          'Tekne boyunun uzunluğuna göre',
        ],
        correctIndex: 1,
      },
    ],
  },
  {
    id: 'M6',
    title: 'Urla Sarnıç Temizliği',
    text:
      'Urla çevresindeki üç tarihi taş sarnıç, kasım sonunda su seviyesi çekilince sekiz gönüllü tarafından özenle temizlendi. ' +
      'Metal aletler taş yüzeye çizik bıraktığı için tabanda biriken tortu katmanı yalnızca plastik küreklerle dışarı çıkarıldı. ' +
      'Sarnıçlardan alınan kum örnekleri tarihlendirme analizi yapılması amacıyla üniversitedeki iki uzmana teslim edildi. ' +
      'Dışarıdan yağmur suyunu taşıyan giriş oluğu, yaprak dolmaması için delikli kireçtaşı bir plakayla örtüldü. ' +
      'Ekip, öğleden sonra artan yağmur riskine karşı tüm çalışmaları her gün saat on üçte tamamladı. ' +
      'Çıkarılan temiz taşlar ise aynı hafta köy meydanındaki alçak duvarın onarımında yeniden kullanıldı. ' +
      'Temizlik öncesinde alanın çevresi fotoğraflanıp eski harita kayıtlarıyla tek tek karşılaştırıldı.',
    questions: [
      {
        question: 'Metne göre tabandaki tortu katmanı neden plastik küreklerle çıkarıldı?',
        options: [
          'Metal kürekler daha ağır olduğu için',
          'Plastik kürekler daha ucuz olduğu için',
          'Metal aletler taş yüzeyi çizdiği için',
          'Su geçirmezlik testine uyduğu için',
        ],
        correctIndex: 2,
      },
      {
        question: 'Yağmur suyunu taşıyan giriş oluğu ne ile örtülmüştür?',
        options: [
          'İnce demir ızgarayla',
          'Delikli kireçtaşı plakayla',
          'Kalın ahşap kapakla',
          'Mavi bez örtüyle',
        ],
        correctIndex: 1,
      },
      {
        question: 'Metne göre ekip çalışmalarını her gün saat kaçta tamamlamıştır?',
        options: ['On üçte', 'On beşte', 'On altıda', 'On birde'],
        correctIndex: 0,
      },
    ],
  },
  {
    id: 'M7',
    title: 'Sinop Rüzgar Defterleri',
    text:
      'Sinop yarımadasındaki eski rüzgar istasyonundan kalan kırk iki gözlem defteri, bin dokuz yüz elli iki yılından itibaren düzenli kayıt içeriyor. ' +
      'Görevliler hava hızını ve yönünü günde dört kez, saat altı, on iki, on sekiz ve yirmi dörtte kurşun kalemle defterlere işlemiş. ' +
      'Kule çatısındaki bakır rüzgar gülü paslanmaması için her yıl iki kez bakım ekibi tarafından kontrol edilmiş. ' +
      'Arşiv kayıtlarına göre en güçlü rüzgar hamleleri kasım ayında ölçülmüş. ' +
      'Yıpranan defter sayfaları temizlendikten sonra asitsiz gri karton kutulara yerleştirildi ve şehir kütüphanesinin ikinci katındaki serin depoya taşındı. ' +
      'Her kutunun dışına yıl aralığı ve gözlemci adı siyah mürekkepli etiketle açıkça yazıldı.',
    questions: [
      {
        question: 'Metne göre görevliler rüzgar kayıtlarını defterlere hangi araçla işlemiştir?',
        options: [
          'Dolma kalemle',
          'Kırmızı tükenmez kalemle',
          'Kurşun kalemle',
          'Siyah mürekkepli fırçayla',
        ],
        correctIndex: 2,
      },
      {
        question: 'Kule çatısındaki bakır rüzgar gülü yılda kaç kez kontrol edilmiştir?',
        options: ['Bir kez', 'İki kez', 'Dört kez', 'Altı kez'],
        correctIndex: 1,
      },
      {
        question: 'Defterler asitsiz gri kutulara alınarak kütüphanenin neresine taşınmıştır?',
        options: [
          'Bodrumdaki camlı salona',
          'Giriş katındaki okuma köşesine',
          'Çatı katındaki açık terasa',
          'İkinci katındaki serin depoya',
        ],
        correctIndex: 3,
      },
    ],
  },
  {
    id: 'M8',
    title: 'Mardin Taş Değirmeni',
    text:
      'Mardin eteklerindeki eski taş değirmen, hasat dönemlerinde sabah beşte başlayan ve öğleden sonra ikide devredilen iki vardiya halinde çalışıyor. ' +
      'İçeride her biri iki yüz kilogram ağırlığında üç adet koyu renkli volkanik taş yavaşça dönerek buğdayı eziyor. ' +
      'Unun aşırı ısınmaması ve kokusunun değişmemesi için çark hızı dakikada yirmi devrin üstüne çıkarılmıyor. ' +
      'Kepek eleme işlemi tozun yayılmaması amacıyla bez çuvalların sıralandığı yan bölmede yapılıyor. ' +
      'Her cuma akşamı vardiya bittikten sonra makineler su değdirilmeden yalnızca kuru sert fırçayla temizleniyor ve kapı kilitlenmeden önce taş aralıkları gözden geçiriliyor. ' +
      'Öğütülen unlar bez çuvallara doldurulup tartıldıktan sonra serin depodaki ahşap paletlere düzenli diziliyor.',
    questions: [
      {
        question: 'Metne göre değirmende her biri iki yüz kilogramlık kaç taş dönmektedir?',
        options: ['İki adet', 'Üç adet', 'Dört adet', 'Beş adet'],
        correctIndex: 1,
      },
      {
        question: 'Unun ısınmaması için çark hızı dakikada en fazla kaç devirde tutulur?',
        options: ['On devir', 'On beş devir', 'Otuz beş devir', 'Yirmi devir'],
        correctIndex: 3,
      },
      {
        question: 'Cuma akşamları makineler nasıl temizlenmektedir?',
        options: [
          'Yalnızca kuru sert fırçayla',
          'Sıcak su ve sabunla',
          'Basınçlı hava tabancasıyla',
          'Islak bez ve sirkeyle',
        ],
        correctIndex: 0,
      },
    ],
  },
];

export const CONDITIONS = {
  Normal: { id: 'Normal', label: 'Normal (Referans)', eccentric: false },
  Statik: { id: 'Statik', label: 'Statik Eksantrik', eccentric: true },
  RSVP: { id: 'RSVP', label: 'RSVP (Kelime Akışı)', eccentric: true },
  Kayan_Serit: { id: 'Kayan_Serit', label: 'Yatay Kayan Şerit', eccentric: true },
};

// All 6 permutations of the 3 eccentric reading conditions
const ECCENTRIC_PERMUTATIONS = [
  ['Statik', 'RSVP', 'Kayan_Serit'],
  ['Statik', 'Kayan_Serit', 'RSVP'],
  ['RSVP', 'Statik', 'Kayan_Serit'],
  ['RSVP', 'Kayan_Serit', 'Statik'],
  ['Kayan_Serit', 'Statik', 'RSVP'],
  ['Kayan_Serit', 'RSVP', 'Statik'],
];

export function countWords(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function parseParticipantNumber(participantId) {
  const raw = String(participantId || 'K01').trim();
  const match = raw.match(/(\d+)/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return (hash % 12) + 1;
}

/**
 * 7-step participant plan:
 *   Step 1: Normal baseline (M7) -> sets fair RSVP/Kayan Şerit start speed (~0.65 × Normal WPM)
 *   Steps 2..7: 3 counterbalanced eccentric conditions × 2 distinct passages each (M1..M6)
 *   Backup unseen passage: M8
 */
export function getExperimentPlan(participantId) {
  const num = parseParticipantNumber(participantId);
  const permIndex = (num - 1) % ECCENTRIC_PERMUTATIONS.length;
  const condOrder = ECCENTRIC_PERMUTATIONS[permIndex];

  const mainPool = PASSAGES.slice(0, 6); // M1..M6
  const shift = (num - 1) % mainPool.length;
  const rotated = mainPool.map((_, i) => mainPool[(shift + i) % mainPool.length]);

  const baselinePassage = PASSAGES[6]; // M7
  const backupPassages = [PASSAGES[7]]; // M8

  const steps = [
    {
      step: 1,
      block: 0,
      condition: CONDITIONS.Normal,
      passage: baselinePassage,
    },
  ];

  // Block 1 (perm order), Block 2 (reversed perm order for extra carry-over balance)
  const block1Order = condOrder;
  const block2Order = [...condOrder].reverse();

  block1Order.forEach((condId, idx) => {
    steps.push({
      step: 2 + idx,
      block: 1,
      condition: CONDITIONS[condId],
      passage: rotated[idx],
    });
  });

  block2Order.forEach((condId, idx) => {
    steps.push({
      step: 5 + idx,
      block: 2,
      condition: CONDITIONS[condId],
      passage: rotated[3 + idx],
    });
  });

  return {
    participantNumber: num,
    permRow: permIndex + 1,
    conditionOrder: condOrder,
    steps,
    backupPassages,
  };
}
