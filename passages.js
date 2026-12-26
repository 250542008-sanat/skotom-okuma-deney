/**
 * passages.js
 * Neutral Turkish reading passages (47-49 words each) with balanced 3-choice
 * factual comprehension checks, condition definitions, and Williams Latin Square
 * counterbalancing for participant IDs (K01, K02, ...).
 */

export const PRACTICE_PASSAGE = {
  id: 'P0',
  title: 'Alıştırma Metni',
  text:
    'Bu kısa deneme metni ekranın yapısına ve okuma akışına alışmanız için hazırlanmıştır. ' +
    'Metni doğal hızınızda, yüksek sesle veya içinizden akıcı biçimde okuyun. ' +
    'Okumaya başlamadan önce başınızı rahat bir konuma getirin ve ekranın orta bölgesine bakmaya devam edin.',
  comprehension: {
    question: 'Metne göre okumaya başlamadan önce başınızı nasıl bir konuma getirmelisiniz?',
    options: [
      'Ekrana iyice yaklaşmış bir konuma',
      'Rahat bir konuma',
      'Sürekli hareket eden bir konuma',
    ],
    correctIndex: 1,
  },
};

export const PASSAGES = [
  {
    id: 'M1',
    title: 'Şehir Parkları',
    text:
      'Şehir parklarındaki geniş yapraklı ağaçlar, yaz aylarında güneş ışığını süzerek asfalt ve beton yüzeylerin aşırı ısınmasını önler. ' +
      'Yapraklardan gerçekleşen buharlaşma çevredeki hava sıcaklığını birkaç derece düşürerek serin bir ortam oluşturur. ' +
      'Ayrıca ağaç kökleri yağmur suyunu toprakta tutarak taşkın riskini azaltır ve kent içindeki gürültü seviyesini doğal biçimde dengeler.',
    comprehension: {
      question: 'Metne göre ağaç kökleri yağmur suyunu toprakta tutarak hangi riski azaltır?',
      options: ['Kuraklık riskini', 'Taşkın riskini', 'Erozyon riskini'],
      correctIndex: 1,
    },
  },
  {
    id: 'M2',
    title: 'Deniz Fenerleri',
    text:
      'Deniz fenerleri, kıyıya yaklaşan gemilerin sığ sulardan ve kayalık burunlardan güvenle uzak durmasını sağlamak amacıyla kurulmuştur. ' +
      'İçlerindeki özel cam mercekler, tek bir ışık kaynağını güçlendirerek kilometrelerce öteye düzenli aralıklarla iletir. ' +
      'Her fenerin kendine özgü bir yanıp sönme ritmi bulunduğundan kaptanlar karanlıkta hangi kıyıda olduklarını haritalardan kolayca belirleyebilir.',
    comprehension: {
      question: 'Metne göre kaptanlar karanlıkta hangi kıyıda olduklarını nasıl belirler?',
      options: [
        'Fenerlerin kendine özgü yanıp sönme ritmiyle',
        'Gemideki pusulanın renk değişimiyle',
        'Kıyıdaki kayalıkların yüksekliğiyle',
      ],
      correctIndex: 0,
    },
  },
  {
    id: 'M3',
    title: 'Bal Arıları',
    text:
      'Bal arıları, çiçeklerden nektar toplamak için kovandan birkaç kilometre uzağa uçabilir ve dönüşte yönlerini güneşin konumuna göre bulur. ' +
      'Zengin bir besin kaynağı keşfeden arı, kovana döndüğünde petek üzerinde belirli bir açıyla dans eder. ' +
      'Bu hareketin yönü ve süresi, diğer arılara çiçeğin tam yönünü ve uzaklığını net biçimde aktarır.',
    comprehension: {
      question: 'Metne göre bal arıları kovandan ayrıldıktan sonra dönüşte yönlerini neye göre bulur?',
      options: [
        'Rüzgarın hızına göre',
        'Çiçeklerin kokusuna göre',
        'Güneşin konumuna göre',
      ],
      correctIndex: 2,
    },
  },
  {
    id: 'M4',
    title: 'Kağıt ve Geri Dönüşüm',
    text:
      'Kağıt üretimi yüzyıllar önce bitki liflerinin suda ezilip ince kalıplara serilmesiyle başlamış ve bilginin kalıcı biçimde saklanmasını kolaylaştırmıştır. ' +
      'Günümüzde kullanılan kağıtların önemli bir bölümü özel tesislerde toplanarak geri dönüştürülür. ' +
      'Lifler yeniden yıkanıp temizlendikten sonra hamur haline getirilir; bu süreç hem su tüketimini hem de orman kesimini belirgin biçimde azaltır.',
    comprehension: {
      question: 'Metne göre kağıt geri dönüşümü aşağıdakilerden hangilerini belirgin biçimde azaltır?',
      options: [
        'Su tüketimi ve orman kesimini',
        'Enerji depolama ve taşıma süresini',
        'Kağıt ağırlığı ve mürekkep maliyetini',
      ],
      correctIndex: 0,
    },
  },
  {
    id: 'M5',
    title: 'Göçmen Kuşlar',
    text:
      'Göçmen kuşlar, havalar soğuyup besin kaynakları azaldığında binlerce kilometrelik uzun yolculuklara çıkarak daha ılıman bölgelere ulaşır. ' +
      'Bu zorlu yolculuk sırasında güneşin açısını, yıldızların yerini ve dünyanın manyetik alanını birlikte kullanarak rotalarını korurlar. ' +
      'Bazı türler ise hava akımlarından yararlanarak enerji harcamasını düşürür ve yolculuklarını daha az yorularak tamamlar.',
    comprehension: {
      question: 'Metne göre bazı göçmen kuş türleri enerji harcamasını nasıl düşürür?',
      options: [
        'Yalnızca gündüz uçarak',
        'Sık sık mola vererek',
        'Hava akımlarından yararlanarak',
      ],
      correctIndex: 2,
    },
  },
  {
    id: 'M6',
    title: 'Zeytin Ağaçları',
    text:
      'Zeytin ağaçları, derin kök yapıları sayesinde kurak yaz dönemlerine ve rüzgarlı kıyı iklimine yüzyıllar boyunca dayanabilir. ' +
      'Sonbahar aylarında olgunlaşan meyveler, kullanım amacına göre yeşil ya da siyah renkteyken özenle toplanır. ' +
      'Erken hasat edilen zeytinler genellikle daha yoğun bir aroma taşır ve soğuk sıkım yöntemiyle işlendiğinde doğal besin değerini korur.',
    comprehension: {
      question: 'Metne göre erken hasat edilen zeytinler hangi özelliğiyle öne çıkar?',
      options: [
        'Daha uzun raf ömrüyle',
        'Daha yoğun aromasıyla',
        'Daha açık kabuk rengiyle',
      ],
      correctIndex: 1,
    },
  },
];

export const CONDITIONS = [
  { mode: 0, code: 'Normal', label: 'Normal (Kontrol)' },
  { mode: 1, code: 'Skotom_Yok', label: 'Skotom — Düzeltme Yok' },
  { mode: 2, code: 'Skotom_Buyutec', label: 'Skotom — Büyüteç (2.0x)' },
  { mode: 3, code: 'Skotom_PRL', label: 'Skotom — PRL Satır/Kelime Açma' },
];

export const PRL_DIRECTIONS = [
  { id: 0, code: 'Ust', label: 'Üst' },
  { id: 1, code: 'Alt', label: 'Alt' },
  { id: 2, code: 'Sol', label: 'Sol' },
  { id: 3, code: 'Sag', label: 'Sağ' },
];

// 4x4 Williams Latin Square (balanced for immediate carry-over effects)
const WILLIAMS_SQUARE = [
  [0, 1, 3, 2],
  [1, 2, 0, 3],
  [2, 3, 1, 0],
  [3, 0, 2, 1],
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

export function getExperimentSequence(participantId) {
  const num = parseParticipantNumber(participantId);
  const rowIndex = (num - 1) % WILLIAMS_SQUARE.length;
  const conditionOrder = WILLIAMS_SQUARE[rowIndex];
  const passageOffset = (num - 1) % PASSAGES.length;

  const rotatedPassages = PASSAGES.map(
    (_, idx) => PASSAGES[(passageOffset + idx) % PASSAGES.length]
  );

  const sequence = conditionOrder.map((mode, stepIdx) => ({
    step: stepIdx + 1,
    condition: CONDITIONS[mode],
    passage: rotatedPassages[stepIdx],
  }));

  return {
    participantNumber: num,
    squareRow: rowIndex + 1,
    sequence,
    remainingPassages: rotatedPassages.slice(4),
  };
}
