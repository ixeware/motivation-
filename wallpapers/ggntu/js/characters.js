'use strict';
// The crew from "Атаги против Курчалоя" (bezopasniye.ru): named students with their own
// looks, lines and habits. Lines are taken from the game, without the rude ones.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util, rnd = U.rnd, clamp = U.clamp;
  const C = GW.chars = {};
  const pick = a => a[(Math.random() * a.length) | 0];

  // ---------- sprite templates (7 px wide, row 0 is for raised hands) ----------
  const T = {
    male: {
      stand: ['.......', '...HHH.', '...HSS.', '...SSS.', '..BTTT.', '..BTTT.', '..BTTT.', '...PPP.', '...P.P.', '...P.P.', '...F.F.'],
      walkA: { 5: '..BTTTA', 8: '..PP.P.', 9: '..P...P', 10: '..F...F' },
      walkB: { 8: '...PP..', 9: '...PP..', 10: '...FF..' },
      panic: { 0: '..A...A', 1: '..THHHT', 2: '..THSST' },
      phone: { 2: '...HSSQ', 3: '...SSSA' },
    },
    tall: {
      stand: ['.......', '...HHH.', '...HSS.', '...SEE.', '..TTTT.', '..TTTT.', '..TTTT.', '..TTTT.', '...PPP.', '...PPP.', '...P.P.', '...P.P.', '...F.F.'],
      walkA: { 5: '..TTTTA', 10: '..PP.P.', 11: '..P...P', 12: '..F...F' },
      walkB: { 10: '...PP..', 11: '...PP..', 12: '...FF..' },
      panic: { 0: '..A...A', 1: '..THHHT', 2: '..THSST' },
      phone: { 2: '...HSSQ', 3: '...SEEA' },
    },
    short: {
      stand: ['.......', '...HHH.', '...HSS.', '...SSS.', '..TTTT.', '..TTTT.', '..TTTT.', '..PPPP.', '..PP.PP', '...F.F.'],
      walkA: { 5: '..TTTTA', 7: '..PPPP.', 8: '.PP..PP', 9: '.F....F' },
      walkB: { 8: '..PPP..', 9: '...FF..' },
      panic: { 0: '..A...A', 1: '..THHHT', 2: '..THSST' },
      phone: { 2: '...HSSQ', 3: '...SSSA' },
    },
    wide: {
      stand: ['.......', '...HHH.', '...HSS.', '...EEE.', '.TTTTT.', 'ATTTTTA', '.TTTTT.', '.TTTTT.', '..PPPP.', '..PPPP.', '..P..P.', '..F..F.'],
      walkA: { 9: '.PP..P.', 10: '.P....P', 11: '.F....F' },
      walkB: { 9: '..PPP..', 10: '..PP...', 11: '..FF...' },
      panic: { 0: '.A....A', 1: '.T.HHHT', 2: '.T.HSST' },
      phone: { 2: '...HSSQ', 3: '...EEEA' },
    },
    female: {
      stand: ['.......', '...CCC.', '..CCSS.', '..CCSS.', '..CDDD.', '...DDD.', '...DDD.', '...KKK.', '...KKK.', '...KKK.', '...F.F.'],
      walkA: { 5: '...DDDA', 9: '..KKKK.', 10: '..F..F.' },
      walkB: { 9: '...KKK.', 10: '...FF..' },
      panic: { 0: '..A...A', 1: '..DCCCD', 2: '..DCSSD' },
      phone: { 2: '..CCSSQ', 3: '..CCSSA' },
    },
    fwide: {
      stand: ['.......', '...CCC.', '..CCSS.', '..CCSS.', '.CDDDD.', '..DDDDA', '..DDDD.', '..DDDD.', '..PPPP.', '..PPPP.', '..P..P.', '..F..F.'],
      walkA: { 9: '.PP..P.', 10: '.P....P', 11: '.F....F' },
      walkB: { 9: '..PPP..', 10: '..PP...', 11: '..FF...' },
      panic: { 0: '.A....A', 1: '.D.CCCD', 2: '.DCCSSD' },
      phone: { 2: '..CCSSQ', 3: '..CCSSA' },
    },
  };
  function frames(tpl, rows) {
    const t = T[tpl];
    let base = t.stand.slice();
    if (rows) for (const k in rows) base[k] = rows[k];
    const W = r => GW.actors.withRows(base, r);
    const walkA = W(t.walkA), walkB = W(t.walkB);
    return [base, walkA, walkB, GW.actors.withRows(walkA, t.panic), GW.actors.withRows(walkB, t.panic), W(t.phone)];
  }

  // ---------- the crew ----------
  const CREW = C.CREW = {
    islam: {
      name: 'ИСЛАМ #1 RANKED CHAD', tpl: 'tall', item: 'barsetka', chad: true, noFlee: true, gold: true, freq: 3,
      c: { H: '#15100c', S: '#d9a77c', E: '#2a1d14', T: '#f2f0ea', P: '#23262d', F: '#151515', Q: '#0d0d10' },
    },
    zurab: {
      name: 'ЗУРАБ ЛЕГЕНДА', tpl: 'wide', heavy: true, freq: 1.4,
      c: { H: '#120c09', S: '#d4a078', E: '#1a120d', T: '#1c1d22', P: '#1c1d22', F: '#f2f2f2', Q: '#0d0d10' },
    },
    chimaev: {
      name: 'ЧИМАЕВ', tpl: 'male', freq: 1.4,
      c: { H: '#8a4a28', S: '#e3b58c', T: '#c4202a', B: '#141414', P: '#202530', F: '#151515', Q: '#0d0d10' },
    },
    amin: {
      name: 'АМИН', tpl: 'tall', phoneLover: true, freq: 2,
      c: { H: '#120d0a', S: '#d6a47c', E: '#d6a47c', T: '#141416', P: '#1f2a3a', F: '#0f0f10', Q: '#0d0d10' },
    },
    admin: {
      name: 'АДМИН', tpl: 'male', rows: { 1: '...HHHH', 2: '...HHS.' }, item: 'journal', guard: true, freq: 1.4,
      c: { H: '#1a120c', S: '#dcae86', T: '#efe6cf', B: '#111111', P: '#2a2f38', F: '#151515', Q: '#0d0d10' },
    },
    ersno: {
      name: 'МОХЬМАД', tpl: 'short', item: 'cards', freq: 1.1,
      c: { H: '#16110d', S: '#d1a07a', T: '#5d626b', P: '#3b3f46', F: '#151515', Q: '#0d0d10' },
    },
    bekhan: {
      name: 'БЕКХАН', tpl: 'male', rows: { 1: '...KKKK' }, freq: 1,
      c: { H: '#16110d', K: '#20232a', S: '#c99067', T: '#2b3a55', B: '#2b3a55', P: '#2b3a55', F: '#f2f2f2', Q: '#0d0d10' },
    },
    adam: {
      name: 'АДАМ', tpl: 'male', fast: true, freq: 0.6,
      c: { H: '#16110d', S: '#d6a47c', T: '#7a7f88', B: '#7a7f88', P: '#3b3f46', F: '#151515', Q: '#0d0d10' },
    },
    amina: {
      name: 'АМИНА', tpl: 'fwide', female: true, heavy: true, pound: true, freq: 1,
      c: { C: '#1d2a4a', S: '#e3b58c', D: '#2e5fb8', P: '#2e5fb8', F: '#f2f2f2', Q: '#0d0d10' },
    },
    // drivers: they ride through in their cars (rides.js) and only walk after bailing out
    appan: {
      name: 'АППАН', tpl: 'male', driver: true, freq: 0, color: '#7fb2ff',
      c: { H: '#120d0a', S: '#d4a27a', T: '#1d4ea8', B: '#1d4ea8', P: '#1a1c22', F: '#f2f2f2', Q: '#0d0d10' },
    },
    rasul: {
      name: 'РАСУЛ', tpl: 'tall', driver: true, freq: 0, color: '#d8dde3',
      c: { H: '#0f0b08', S: '#d0a07a', E: '#0f0b08', T: '#121214', P: '#121214', F: '#151515', Q: '#0d0d10' },
    },
  };
  // нефоры с набережной у Грозный Молла (not real people: archetypes)
  const NEFORS = C.NEFORS = {
    emo: { name: 'ЭМО', color: '#ff7ac8', tpl: 'male', rows: { 1: '..HHHH.', 2: '..HHHS.' }, c: { H: '#0b0b10', S: '#efd5c0', T: '#17171c', B: '#e0478f', P: '#101014', F: '#f0f0f0', Q: '#0d0d10' } },
    gotka: { name: 'ГОТКА', color: '#c9a6ff', tpl: 'female', female: true, item: 'cross', c: { C: '#0d0d12', S: '#f0dccd', D: '#121216', K: '#0d0d12', F: '#2a2a2e', Q: '#0d0d10' } },
    punk: { name: 'ПАНК', color: '#ff6a5a', tpl: 'male', noFlee: true, rows: { 0: '....R..', 1: '...SRS.' }, c: { R: '#e0302a', H: '#e0302a', S: '#e3b58c', T: '#2a2a2e', B: '#c9ced2', P: '#4f6a8a', F: '#111111', Q: '#0d0d10' } },
    metal: { name: 'МЕТАЛЛИСТ', color: '#b8c0cc', tpl: 'male', noFlee: true, headbang: true, rows: { 1: '..HHHH.', 2: '..HHSS.', 3: '..HSSS.', 4: '..HTTT.', 5: '..HTTT.' }, c: { H: '#0b0b0e', S: '#dcae86', T: '#141416', B: '#141416', P: '#141416', F: '#2a2a2e', Q: '#0d0d10' } },
    skater: { name: 'СКЕЙТЕР', color: '#9be36a', tpl: 'male', skate: true, item: 'board', rows: { 1: '..KKKK.' }, c: { K: '#c0392b', H: '#2a1d14', S: '#d6a47c', T: '#3c6e47', B: '#3c6e47', P: '#7a6a55', F: '#f2f2f2', Q: '#0d0d10' } },
    animeshnica: { name: 'АНИМЕШНИЦА', color: '#ffb3e0', tpl: 'female', female: true, item: 'plush', rows: { 0: '..C.C..' }, c: { C: '#f3b6cf', S: '#f0d0b4', D: '#a9c7f0', K: '#2a2f4a', F: '#f2f2f2', Q: '#0d0d10' } },
    rapper: { name: 'РЭПЕР', color: '#f5a742', tpl: 'tall', item: 'chain', c: { H: '#120d0a', S: '#c99067', E: '#120d0a', T: '#ececec', P: '#1c1c20', F: '#f2f2f2', Q: '#0d0d10' } },
    altushka: { name: 'АЛЬТУШКА', color: '#8fe0ff', tpl: 'female', female: true, c: { C: '#121216', S: '#f2dcca', D: '#1a1a1f', K: '#7a2a4a', F: '#121216', Q: '#0d0d10' } },
  };
  for (const k in NEFORS) { NEFORS[k].group = 'nefor'; NEFORS[k].freq = 1; }
  const ALL = Object.assign({}, CREW, NEFORS);
  for (const k in ALL) { ALL[k].key = k; ALL[k].c.A = ALL[k].c.S; }

  // own lines (from the game) and lines about others: [speaker, text, needs-this-one-present]
  const LINES = {
    islam: {
      idle: ['СТЕЙ ХАРД', 'СЕБОЗОЛ ВЗЯЛ. КОЛА ТОЖЕ ЕСТЬ', 'КУРЧАЛОЙ, НУ КАК ТАМ, ЗАВИДУЕТЕ?', 'ШАМПУНЬ +40 К УДАЧЕ', 'ЖДУ В 55-Й МАРШРУТКЕ', 'НЕ УСПОКОЮСЬ, ПОКА 4 ЭТАЖА НЕ НАЙДУ', 'МАКРОЭКОНОМИКА - НЕ ХАЛЯЛЬНЫЙ ПРЕДМЕТ'],
      land: ['+10000000000000000 AURA', 'ЛЕГЧАЙШЕЕ ЗАЯВЛЕНИЕ В МОЕЙ ЖИЗНИ', 'СТЕЙ ХАРД', 'ПОТРОГАЙТЕ ТРАВУ'],
      react: ['ПОТРОГАЙТЕ ТРАВУ', 'ТЕПЕРЬ ОТДЫХАЙТЕ, РЕБЯТА', '+10000000000000000 AURA', 'МЫ ОТПРАВЛЯЕМ СИЛЬНЕЙШЕГО'],
      throw: ['КТО ХОТЕЛ ШАМПУНЬ? ЛОВИ', 'СЕБОЗОЛ-ДУШ!', 'Я КОПИЛ УЛЬТУ. ТЕПЕРЬ ВСЕ ЧИСТЫЕ', 'КОЛА, ШАМПУНЬ, ВСЁ ЕСТЬ'],
      firstClass: ['НА ПЕРВУЮ ПАРУ НЕ ИДУ', 'МАКРОЭКОНОМИКА - НЕ ХАЛЯЛЬНЫЙ ПРЕДМЕТ'],
    },
    zurab: {
      idle: ['ТЫ НА КЛЕШ НЕ СМОТРИ, Я ЗУРАБ', 'ГРУДЬ КАЧАЮ', 'Я ВООБЩЕ В 13 ПРОСЫПАЮСЬ', 'ДАЖЕ ТРЕНЕР ОФИГЕЛ', 'ЖИМ НОГАМИ 300 КГ. ПРИСЕД 100 КГ', 'АЙ ЛЕВ. ТИГР МОЙ'],
      blast: ['БАЛЯ МА ЗВЕРЬ ЙУ СО', 'ХОДИ ОГЛЯДЫВАЙСЯ', 'ТОЛПОЙ ЗАБЕЙТЕ МЕНЯ'],
    },
    chimaev: {
      idle: ['Я СОЛО ЗА КУРЧАЛОЙ ТАЩУ', 'МЕЙН ХОГ', 'ТЯЖЕЛО В УЧЕНИИ, ЛЕГКО В БОЮ', 'БУЛЛС Ю И', 'МОЙ РАБОЧИЙ ВЕС', 'САМЫЙ БЕДНЫЙ СТУДЕНТ КУРЧАЛОЯ', 'ПОСОВЕТУЙТЕ ЕДУ ДЛЯ МАССЫ'],
      blast: ['НЕ БУДИТЕ ВО МНЕ ЗВЕРЯ', 'СКИЛЛ VS СПАМ'],
    },
    amin: {
      idle: ['КОРОЛЬ РЕЙДЖБАЙТА', 'СЕЙ МАЙ НЕЙМ', 'У МЕНЯ 2 ЛЯРДА ТОКЕНОВ ЗА МЕСЯЦ', 'ЧАТГПТ, ДОБАВЬ ЗАПЯТУЮ', 'СТАРТАП B2B SAAS С AI-ЧАТБОТОМ', 'МЫ ПОД КОФЕИНОМ', 'ТЫ БУДЕШЬ УЧИТЬСЯ'],
      blast: ['ТЫ БУДЕШЬ УЧИТЬСЯ', 'МЫ ПОД КОФЕИНОМ'],
    },
    admin: {
      idle: ['ВНИМАНИЕ! ЗАВТРА УЧИМСЯ!', 'КТО НА ПАРЕ?', 'Я СО СВОИМ СТУЛОМ', 'КТО СЕГОДНЯ ИДЁТ В УНИК?', 'СЕГОДНЯ НЕ УЧИМСЯ', 'КОЛЫ ХВАТАЕТ', 'ЗАВТРА БИЗНЕС-ТРЕНИНГ У НАС'],
      late: ['Н ДИЛНА ХЬУН', 'ШУЬН Н ДИЛАН', 'ПРОГУЛ УБИВАЕТ', 'Н'],
      blast: ['КТО НА ПАРЕ?', 'СЕГОДНЯ НЕ УЧИМСЯ'],
    },
    ersno: {
      idle: ['ЙОУ', 'ОДНА МИНУТА', 'ГО СО МНОЙ', 'НА КАРТЕ 20 РУБЛЕЙ', 'ЧЕРЕЗ МИНУТ 20', 'ВААЛЕЙКУМ АССАЛАМ', 'ERSNO - ЭТО Я. МОХЬМАД - ТОЖЕ Я', 'БИЗНЕС БАБКИ', 'ПО НОМЕРУ КАРТЫ'],
      blast: ['ЧУЮ ПОДВОХ', 'МНЕ БОЯТЬСЯ?'],
    },
    bekhan: {
      idle: ['АССАЛАМ АЛАЙКУМ', 'ДАВАЙТЕ 1 НА 1', 'ГЛАВНОЕ В ЖИЗНИ - 115 ЛЁЖА', 'ЖИЗНЬ ТОЖЕ ИГРА', 'ЗАПОМНИ, БРАТ', 'А ПРИЗ КАКОЙ?', 'Я ЗА ТЕБЯ ПЕРЕЖИВАЮ'],
      blast: ['ЗАПОМНИ, БРАТ', 'ГАЗУ'],
    },
    adam: {
      idle: ['АССАЛАМУ 1АЛЕЙКУМ', 'НОВЕНЬКИЙ Я ТУТ', 'Я ДВА ЧАСА КАК ПРОСНУЛСЯ'],
      blast: ['УВААААЙЙ'],
    },
    amina: {
      idle: ['РАССТУПИТЕСЬ, ТАНК ИДЁТ', 'КТО ТУТ НАШИХ ОБИЖАЕТ?', 'ВСТАНЬТЕ ЗА МНОЙ. МНЕ НЕ ТЯЖЕЛО', 'ШАУРМУ ДОЕМ - И В БОЙ'],
      pound: ['ПЛЮХНУЛАСЬ!', 'ЭТО НЕ ЗЕМЛЕТРЯС. ЭТО Я СЕЛА', 'ВСЕ ЛЕЖАТ? ИЗВИНИТЕ', 'ОЙ. Я ПРИСЕЛА'],
    },
  };
  Object.assign(LINES, {
    appan: { idle: ['СХОД РАЗВАЛ Д1АЯЬЛ', '340I НА ХОДУ'], blast: ['СХОД РАЗВАЛ Д1АЯЬЛ'], react: ['СХОД РАЗВАЛ Д1АЯЬЛ'], hit: ['СХОД РАЗВАЛ Д1АЯЬЛ'] },
    rasul: { idle: ['GLE 53 НА ХОДУ', 'АМГ - ЭТО ЗВУК'], blast: ['ЭЭ, МАШИНУ НЕ ТРОГАЙ!', 'ПОЛИРОВКУ ПОЦАРАПАЛ!'], hit: ['ЭЭ, МАШИНУ НЕ ТРОГАЙ!', 'ПОЛИРОВКУ ПОЦАРАПАЛ!', 'ЭТО ЖЕ АМГ!'] },
    emo: { idle: ['ЭТО НЕ ФАЗА, МАМ', 'МЕНЯ НИКТО НЕ ПОНИМАЕТ', 'ДОЖДЬ - МОЯ ПОГОДА', 'ЧЁРНЫЙ - МОЙ ЦВЕТ', 'ЧЁЛКА НА ГЛАЗ - ЭТО СТИЛЬ'], blast: ['КАК И МОЯ ДУША', 'ВСЁ ТЛЕН'] },
    gotka: { idle: ['СОЛНЦЕ СЛИШКОМ ЯРКОЕ', 'Я ЖДУ НОЧЬ', 'ЛЮБЛЮ ТУМАН', 'СУНЖА СЕГОДНЯ МРАЧНАЯ'], blast: ['КРАСИВО ГОРИТ', 'ТЛЕН И ПЕПЕЛ'] },
    punk: { idle: ['ПАНКИ ХОЙ!', 'АНАРХИЯ!', 'ИРОКЕЗ НЕ ТРОГАТЬ', 'ДАЙ ГИТАРУ, ЩАС СЫГРАЮ'], blast: ['ВОТ ЭТО ПАНК!', 'ЕЩЁ! ЕЩЁ!'], react: ['ВОТ ЭТО ПАНК!', 'ХОЙ!', 'ЕЩЁ ДАВАЙ!'] },
    metal: { idle: ['МЕТАЛ НАВСЕГДА', 'ГРОМЧЕ!', 'СЛЫШАЛ НОВЫЙ АЛЬБОМ?', 'ВОЛОСЫ НЕ СТРИГУ'], blast: ['ЭТО ЖЕ ТЯЖЁЛЫЙ МЕТАЛЛ!', 'СОЛО НА ГИТАРЕ!'], react: ['ЭТО ЖЕ ТЯЖЁЛЫЙ МЕТАЛЛ!', 'ГРОМЧЕ!', 'ХЕДБЭНГ!'] },
    skater: { idle: ['КИКФЛИП ВИДЕЛ?', 'НАБЕРЕЖНАЯ - ЛУЧШИЙ СПОТ', 'ОЛЛИ!', 'ДОСКА НОВАЯ'], blast: ['ЖЁСТКО', 'ВАЛИМ!'] },
    animeshnica: { idle: ['НЯ!', 'ЭТО ПРЯМ КАК В АНИМЕ', 'СЕМПАЙ, ЗАМЕТЬ МЕНЯ', 'КАВАЙ!'], blast: ['ЭТО ЖЕ ГРОБНИЦА ЗЛА?!', 'ЗА ВАРУДО?!'] },
    rapper: { idle: ['ЙОУ, ЭТО ФРИСТАЙЛ', 'НА БИТЕ', 'ПЕРВЫЙ АЛЬБОМ ЗАВТРА', 'ЦЕПЬ НАСТОЯЩАЯ'], blast: ['ВОТ ЭТО ДРОП!', 'БИТ ВЗОРВАЛСЯ'] },
    altushka: { idle: ['Я НЕ КАК ВСЕ', 'ТЫ ВООБЩЕ ЗНАЕШЬ ЭТУ ГРУППУ?', 'НОВЫЙ ЦВЕТ ВОЛОС', 'ЭСТЕТИКА НАБЕРЕЖНОЙ'], blast: ['ЭСТЕТИКА', 'ЗАПИШУ В СТОРИС'] },
  });
  const CROSS = [
    ['islam', 'АМИН ВИТАМИН', 'amin'], ['chimaev', 'ВИТАМИН, ПОМОГАЙ', 'amin'], ['zurab', 'ГОЛОС АМИНА ВСЁ РЕШИТ', 'amin'],
    ['islam', 'АМИНА ПРИШЛА. МОЖНО ВЫДОХНУТЬ', 'amina'], ['bekhan', 'НАШ ТАНК В СИНЕМ КОСТЮМЕ', 'amina'],
    ['islam', 'АДМИН ИЗДАЛ УКАЗ', 'admin'], ['islam', 'ЧЕРЕЗ ОДНУ МИЛЛИСЕКУНДУ Н СТАВИТ', 'admin'], ['amin', 'АДМИН СКАЗАЛ, ЧТО НЕ БУДЕТ', 'admin'],
    ['islam', 'НАШИ ДЕНЬГИ В БЕЗОПАСНОСТИ?', 'ersno'], ['zurab', 'ДАЖЕ МОХЬМАД ЛУЧШЕ', 'ersno'], ['amin', '1000 Р. МНЕ НА КАРТУ', 'ersno'],
    ['zurab', 'БЕКХАН ЕСТ ЛАГМАН', 'bekhan'], ['chimaev', 'БЕКХАН ЛЕВ', 'bekhan'], ['chimaev', 'СЕЛЬСКИЙ', 'bekhan'],
    ['bekhan', 'АДАМ ВСЕГДА НА СВЯЗИ', 'adam'], ['chimaev', 'АДАМ, КЛЕШ РОЯЛ ИЛИ ДЕВУШКИ?', 'adam'],
    ['chimaev', 'ЕСТЬ ЖЕЛАНИЕ КУПИТЬ ШАМПУНЬ ДРУГУ?', 'islam'], ['amin', 'ЭТО БЫЛО 1 ДУШ НАЗАД', 'islam'], ['zurab', 'ЕЩЕ И ШАМПУНЬ', 'islam'],
    ['amin', 'АМИН ПО КАЙФУ ТЕЛЕФОН НЕ БЕРЁТ', null], ['chimaev', 'ТИШЕ... ЗУРАБ... УСПОКОЙСЯ...', 'zurab'],
    ['emo', 'ГОТКА, ТЫ МЕНЯ ПОНИМАЕШЬ', 'gotka'], ['gotka', 'ЭМО - ЭТО ФАЗА, А ГОТ - НАВСЕГДА', 'emo'],
    ['punk', 'МЕТАЛЛИСТ, ДАВАЙ ГРУППУ СОБЕРЁМ', 'metal'], ['metal', 'ТОЛЬКО ЕСЛИ БЕЗ ПОПСЫ', 'punk'],
    ['rapper', 'СКЕЙТЕР, СНИМИ МНЕ КЛИП', 'skater'], ['skater', 'ПОСЛЕ КИКФЛИПА', 'rapper'],
    ['animeshnica', 'АЛЬТУШКА, ГО НА КОСПЛЕЙ', 'altushka'], ['altushka', 'ТОЛЬКО ЕСЛИ НИКТО НЕ УЗНАЕТ', 'animeshnica'],
  ];

  let bubbles = [], items = [], spawnT = 4, chatT = 6;
  C.enabled = true;

  function present() {
    const m = {};
    for (const s of GW.actors.students) if (s.ch && s.state !== 'enter') m[s.ch.key] = s;
    return m;
  }
  function canTalk(s) { return s && s.state !== 'fly' && s.state !== 'down' && s.state !== 'inhole' && s.state !== 'enter' && s.alpha > 0.5; }

  C.sayText = function (s, text, dur) {
    if (!canTalk(s)) return;
    bubbles = bubbles.filter(b => b.s !== s);
    if (bubbles.length >= 3) bubbles.shift();
    bubbles.push({ s, text, t: dur || 3.6, red: text === 'Н' });
  };
  // speech bubble over any object with x, y (cars, units): { x, y, fh }
  C.sayAt = function (obj, text, dur) {
    bubbles = bubbles.filter(b => b.s !== obj);
    if (bubbles.length >= 4) bubbles.shift();
    if (!obj.sheet) obj.sheet = { fh: obj.fh || 8 };
    bubbles.push({ s: obj, text, t: dur || 3, free: true });
  };
  C.say = function (s, kind) {
    const L = LINES[s.ch.key];
    const arr = (L && (L[kind] || L.idle)) || null;
    if (arr) C.sayText(s, pick(arr));
  };

  function spawnChar(key, at) {
    const def = ALL[key];
    const A = GW.actors, L = GW.world.L;
    const s = A.baseStudent();
    s.ch = def; s.female = !!def.female;
    s.sheet = A.buildSheet(frames(def.tpl, def.rows), def.c);
    s.umb = def.key === 'islam' ? null : s.umb;
    s.sp = def.fast ? rnd(24, 30) : def.skate ? rnd(34, 42) : def.chad ? rnd(15, 18) : rnd(16, 22);
    const fromLeft = Math.random() < 0.5;
    s.dir = fromLeft ? 1 : -1;
    s.x = at !== undefined ? at : (fromLeft ? -6 : L.playW + 6);
    s.y = s.ly;
    s.state = 'walk';
    const h = A.hour || 12;
    if (def.guard && h > 7.6 && h < 10.2) { s.goal = 'guard'; s.tx = L.b.doorX1 + 16 + rnd(0, 6); }
    else if (def.key === 'islam' && h < 9.6) { s.goal = 'pass'; s.skipFirst = true; }
    else if (!A.doorBlocked() && Math.random() < 0.45) { s.goal = 'enter'; s.tx = L.b.cx + rnd(-6, 6); }
    else s.goal = 'pass';
    s.shampooT = rnd(8, 20);
    A.students.push(s);
    return s;
  }
  C.spawn = spawnChar;

  // a few нефоры hang out together by the railing
  function spawnGroup(keys, x) {
    const L = GW.world.L;
    const ly = rnd(L.laneBot - 4, L.laneBot);
    keys.forEach((k, i) => {
      const s = spawnChar(k, x + (i - (keys.length - 1) / 2) * 8);
      s.ly = ly + rnd(-1, 1); s.y = s.ly;
      s.state = 'idle'; s.idleLeft = rnd(50, 110); s.goal = 'pass'; s.hang = true;
      s.dir = i < keys.length / 2 ? 1 : -1;
    });
  }
  C.spawnGroup = spawnGroup;
  function neforScene() { const sc = GW.world.scene; return !!(sc && sc.props && sc.props.nefors); }

  C.init = function () {
    bubbles = []; items = [];
    if (!C.enabled) return;
    const L = GW.world.L;
    const isl = spawnChar('islam', rnd(L.playW * 0.2, L.playW * 0.8));
    isl.goal = isl.goal === 'enter' ? 'pass' : isl.goal;
    const others = Object.keys(CREW).filter(k => k !== 'islam' && !CREW[k].driver);
    for (let i = 0; i < 2; i++) spawnChar(others.splice((Math.random() * others.length) | 0, 1)[0], rnd(20, L.playW - 20));
    if (neforScene()) {
      spawnGroup(['emo', 'gotka', 'altushka'], rnd(L.playW * 0.12, L.playW * 0.3));
      spawnGroup(['punk', 'metal', 'rapper'], rnd(L.playW * 0.62, L.playW * 0.82));
      spawnChar('skater', rnd(20, L.playW - 20));
      spawnChar('animeshnica', rnd(20, L.playW - 20));
    }
    spawnT = rnd(10, 20); chatT = rnd(2, 5);
    setTimeout(() => { if (isl && canTalk(isl)) C.sayText(isl, 'ИСЛАМ #1 RANKED CHAD НА МЕСТЕ'); }, 1500);
  };

  // reactions called from actors
  C.react = function (s, fromX) {
    if (s.reactCd > 0) return;
    s.reactCd = 6;
    s.dir = s.x < fromX ? 1 : -1;
    if (Math.random() < 0.7) C.say(s, LINES[s.ch.key] && LINES[s.ch.key].react ? 'react' : 'blast');
  };
  C.nearBlast = function (s, x, y, power) {
    const k = s.ch.key;
    if (s.reactCd > 0) return;
    if (s.ch.pound && canTalk(s) && Math.abs(s.x - x) < 140) { s.reactCd = 9; s.poundT = 0.45; s.state = 'idle'; s.idleLeft = 1.2; return; }
    if (Math.random() < 0.5) { s.reactCd = 7; C.say(s, LINES[k].blast ? 'blast' : 'idle'); }
  };

  C.drawItem = function (ctx, s, t) {
    const d = s.dir > 0 ? 1 : -1, x = Math.round(s.x), y = Math.round(s.y);
    const it = s.ch.item;
    if (it === 'barsetka') {
      ctx.fillStyle = '#3b2a1e';
      ctx.fillRect(x - d, y - 10, 1, 1); ctx.fillRect(x, y - 9, 1, 1); ctx.fillRect(x + d, y - 8, 1, 1);
      ctx.fillStyle = '#5a3d28'; ctx.fillRect(d > 0 ? x + 1 : x - 2, y - 7, 2, 2);
      if (s.throwT > 0) { ctx.fillStyle = '#f4f8fb'; ctx.fillRect(x + d * 3, y - 10, 1, 3); ctx.fillStyle = '#2f86c8'; ctx.fillRect(x + d * 3, y - 9, 1, 1); }
    } else if (it === 'journal') {
      ctx.fillStyle = '#1d1d22'; ctx.fillRect(d > 0 ? x + 3 : x - 4, y - 8, 2, 3);
      ctx.fillStyle = '#e0302a'; ctx.fillRect(d > 0 ? x + 3 : x - 3, y - 7, 1, 1);
    } else if (it === 'board') {
      const yb = y + (s.hop || 0) + 1;
      ctx.fillStyle = '#7a4a26'; ctx.fillRect(x - 3, yb, 7, 1);
      ctx.fillStyle = '#d8d8d8'; ctx.fillRect(x - 2, yb + 1, 1, 1); ctx.fillRect(x + 2, yb + 1, 1, 1);
    } else if (it === 'plush') {
      ctx.fillStyle = '#f7a8c8'; ctx.fillRect(x + d * 3, y - 7, 2, 2); ctx.fillRect(x + d * 3, y - 8, 1, 1);
    } else if (it === 'chain') {
      ctx.fillStyle = '#f0c75a'; ctx.fillRect(x + d, y - 9 + (s.hop || 0), 1, 1); ctx.fillRect(x, y - 8 + (s.hop || 0), 1, 1);
    } else if (it === 'cross') {
      ctx.fillStyle = '#d8dde3'; ctx.fillRect(x + d, y - 7, 1, 2); ctx.fillRect(x + d - 1, y - 6, 3, 1);
    } else if (it === 'cards') {
      const cx = x + d * 3;
      ctx.fillStyle = '#e3c46a'; ctx.fillRect(cx, y - 8, 1, 1);
      ctx.fillStyle = '#2f86c8'; ctx.fillRect(cx + d, y - 9, 1, 1);
      ctx.fillStyle = '#e0302a'; ctx.fillRect(cx, y - 9, 1, 1);
      ctx.fillStyle = '#4caf50'; ctx.fillRect(cx + d, y - 8, 1, 1);
    }
  };

  C.update = function (dt, hour) {
    const A = GW.actors, L = GW.world.L;
    if (!A || !L) return;
    for (const b of bubbles) b.t -= dt;
    bubbles = bubbles.filter(b => b.t > 0 && (b.free ? !b.s.dead : (b.s.state !== 'inhole' && A.students.includes(b.s))));
    const here = present();
    if (!C.enabled) return;
    // arrivals
    spawnT -= dt;
    if (spawnT <= 0) {
      spawnT = rnd(14, 30);
      const n = Object.keys(here).filter(k => CREW[k]).length;
      if (neforScene() && Math.random() < 0.5) {
        const free = Object.keys(NEFORS).filter(k => !here[k]);
        if (free.length >= 2 && Math.random() < 0.5) spawnGroup(free.sort(() => Math.random() - 0.5).slice(0, 2), rnd(30, L.playW - 30));
        else if (free.length) spawnChar(pick(free));
      } else if (n < 4) {
        const free = Object.keys(CREW).filter(k => !here[k] && !CREW[k].driver);
        let sum = 0; for (const k of free) sum += CREW[k].freq;
        let r = Math.random() * sum;
        for (const k of free) { r -= CREW[k].freq; if (r <= 0) { const s = spawnChar(k); if (Math.random() < 0.5) setTimeout(() => C.say(s, 'idle'), 1500); break; } }
      }
    }
    // chatter
    chatT -= dt;
    if (chatT <= 0) {
      chatT = rnd(6, 12);
      const keys = Object.keys(here).filter(k => canTalk(here[k]));
      if (keys.length) {
        const cross = CROSS.filter(([sp, , about]) => here[sp] && canTalk(here[sp]) && (about === null || here[about]));
        if (cross.length && Math.random() < 0.45) { const [sp, text] = pick(cross); C.sayText(here[sp], text); }
        else { const k = pick(keys); C.say(here[k], k === 'islam' && here[k].skipFirst && hour < 9.6 ? 'firstClass' : 'idle'); }
      }
    }
    for (const s of A.students) {
      if (!s.ch) continue;
      if (s.reactCd > 0) s.reactCd -= dt;
      if (s.throwT > 0) s.throwT -= dt;
      const def = s.ch;
      // the староста guards the door in the morning
      if (s.goal === 'guard' && s.state === 'walk' && Math.abs(s.x - s.tx) < 2) { s.state = 'idle'; s.idleLeft = rnd(40, 90); s.dir = -1; s.goal = 'pass'; s.guarding = true; }
      if (s.guarding && s.state !== 'idle') s.guarding = false;
      if (s.guarding && hour > 9 && s.nCd === undefined) s.nCd = 0;
      if (s.guarding && hour > 9) {
        s.nCd -= dt;
        const late = A.students.find(o => o.state === 'enter' && !o.ch && !o.marked && Math.abs(o.x - s.x) < 40);
        if (late && s.nCd <= 0) { late.marked = true; s.nCd = 3; C.sayText(s, Math.random() < 0.5 ? 'Н' : pick(LINES.admin.late), 2.4); }
      }
      // Амина «плюхнулась»: everyone around falls over
      if (s.poundT > 0) {
        s.poundT -= dt;
        if (s.poundT <= 0) {
          GW.fx.addShake(2.5);
          GW.sfx.thud(s.x);
          for (let i = 0; i < 14; i++) GW.fx.smoke(s.x + rnd(-14, 14), s.y - 1, 'dust', rnd(2, 3), rnd(-30, 30), rnd(-14, -4), rnd(0.8, 1.6));
          for (const o of A.students) if (o !== s && !o.ch && Math.abs(o.x - s.x) < 34 && Math.abs(o.y - s.y) < 12 && o.state !== 'fly') A.launch(o, (o.x - s.x) * 3, rnd(-90, -50), rnd(-6, 6));
          C.say(s, 'pound');
        }
      }
      // Ислам and his Себозол
      if (def.key === 'islam' && canTalk(s)) {
        s.shampooT -= dt;
        if (s.shampooT <= 0) {
          s.shampooT = rnd(16, 32);
          const tgt = A.students.find(o => !o.ch && (o.state === 'walk' || o.state === 'idle' || o.state === 'flee' || o.state === 'cover') && Math.abs(o.x - s.x) > 12 && Math.abs(o.x - s.x) < 80);
          if (tgt) {
            const tt = 0.7, sx = s.x + (tgt.x > s.x ? 3 : -3), sy = s.y - 9;
            s.dir = tgt.x > s.x ? 1 : -1; s.throwT = 0.5;
            items.push({ x: sx, y: sy, vx: (tgt.x - sx) / tt, vy: (tgt.y - 6 - sy) / tt - 0.5 * 380 * tt, t: 0, tt, tgt });
            C.say(s, 'throw');
            GW.sfx.throwIt(s.x);
          }
        }
      }
      if (def.phoneLover && s.state === 'walk' && Math.random() < dt * 0.08) { s.state = 'phone'; s.phoneLeft = rnd(3, 6); }
      s.hop = 0;
      if (def.headbang && s.state === 'idle') s.hop = ((GW.realT * 7) | 0) % 2;
      if (def.skate) {
        if (s.ollie > 0) { s.ollie -= dt; s.hop = -Math.round(Math.sin((1 - s.ollie / 0.45) * Math.PI) * 4); }
        else if ((s.state === 'walk' || s.state === 'flee') && Math.random() < dt * 0.25) s.ollie = 0.45;
      }
    }
    // flying shampoo bottles
    for (let i = items.length - 1; i >= 0; i--) {
      const b = items[i];
      b.t += dt; b.vy += 380 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.t >= b.tt) {
        for (let k = 0; k < 14; k++) GW.fx.drop(b.x, b.y, rnd(-50, 50), rnd(-90, -20), k % 3 ? '#f4f8fb' : '#8fd0ff');
        for (let k = 0; k < 4; k++) GW.fx.smoke(b.x + rnd(-4, 4), b.y, 'steam', 2, rnd(-6, 6), rnd(-10, -2), rnd(0.8, 1.4));
        GW.actors.touch(b.x, b.y + 6, 9, 'slow');
        GW.sfx.glass(b.x);
        items.splice(i, 1);
      }
    }
  };

  C.drawWorld = function (ctx) {
    for (const b of items) {
      ctx.fillStyle = '#f4f8fb'; ctx.fillRect(Math.round(b.x), Math.round(b.y) - 1, 1, 3);
      ctx.fillStyle = '#2f86c8'; ctx.fillRect(Math.round(b.x), Math.round(b.y), 1, 1);
    }
  };

  // names and speech bubbles, drawn after the night tint so they stay readable
  C.drawOverlay = function (ctx, t) {
    const F = GW.font, L = GW.world.L;
    // names: stacked so neighbours do not overlap
    const tags = [];
    for (const s of GW.actors.students) {
      if (!s.ch || !canTalk(s) || s.state === 'cover') continue;
      const fh = s.sheet.fh || 11;
      const w = F.width(s.ch.name);
      tags.push({ s, w, x: clamp(Math.round(s.x - w / 2), 1, L.playW - w - 1), y: Math.round(s.y) - fh - 6 });
    }
    tags.sort((p, q) => q.y - p.y);
    const placed = [];
    for (const g of tags) {
      for (let k = 0; k < 6; k++) {
        const hitTag = placed.find(o => g.x < o.x + o.w + 2 && o.x < g.x + g.w + 2 && Math.abs(o.y - g.y) < (o.s.ch.gold || g.s.ch.gold ? 12 : 7));
        if (!hitTag) break;
        g.y = hitTag.y - (hitTag.s.ch.gold || g.s.ch.gold ? 12 : 7);
      }
      placed.push(g);
      g.s.tagY = g.y;
      const name = g.s.ch.name;
      if (g.s.ch.gold) {
        const cx = clamp(Math.round(g.s.x), g.x + 2, g.x + g.w - 3), y = g.y;
        ctx.fillStyle = '#ffd23f';
        ctx.fillRect(cx - 2, y - 4, 1, 2); ctx.fillRect(cx, y - 5, 1, 3); ctx.fillRect(cx + 2, y - 4, 1, 2); ctx.fillRect(cx - 2, y - 2, 5, 1);
        F.draw(ctx, name, g.x, y, '#ffd23f', '#3a1f0a');
      } else {
        ctx.globalAlpha = 0.9;
        F.draw(ctx, name, g.x, g.y, g.s.ch.color || '#eef1f5', '#1a2030');
        ctx.globalAlpha = 1;
      }
    }
    for (const b of bubbles) {
      const s = b.s;
      const fh = s.sheet.fh || 11;
      const red = b.red;
      const w = red ? 9 : F.width(b.text) + 6, h = red ? 11 : 9;
      const ax = Math.round(s.x), ay = s.ch && s.tagY !== undefined ? s.tagY - (s.ch.gold ? 7 : 2) : Math.round(s.y) - fh - 7;
      const x = clamp(ax - Math.round(w / 2), 1, L.playW - w - 1), y = ay - h;
      ctx.globalAlpha = Math.min(1, b.t * 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2);
      ctx.fillRect(clamp(ax, x + 2, x + w - 3), y + h, 1, 2);
      if (red) { F.draw(ctx, 'Н', x + 3, y + 3, '#d42a30'); }
      else F.draw(ctx, b.text, x + 3, y + 2, '#1a1e28');
      ctx.globalAlpha = 1;
    }
  };
})();
