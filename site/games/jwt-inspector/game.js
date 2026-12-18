import {crisis, encounter, outcome, dispatch} from './crisis.js';
// A fictional, signed harbor-pass profile. All clocks are UTC, with no clock skew.
export const days = [
  ['最初の郵便船', '灯送りの祭りまで、あと七日。灯台に届いた手紙は、祭りの夜に無線で読み上げられる。'],
  ['早すぎる朝', '濃霧で船のダイヤが乱れた。今日から利用開始時刻 nbf も窓口で確認する。'],
  ['海峡の封鎖', '凪島との協定が停止。今日から発行者 iss は灯ノ浦（akari）だけを認める。'],
  ['ふたつの桟橋', '貨物の受付を分離した。旅客用の宛先 gate が aud に含まれるか確認せよ。'],
  ['盗まれた鍵', '灯ノ浦の署名鍵 A1 が漏えい。署名が合っても旧鍵は無効。新しい鍵 A2 だけを認める。'],
  ['そっくりな券', '売店の引換券が紛れ込んだ。署名方式 alg と券種 typ も港の規定に照らすこと。'],
  ['灯送りの夜', '今夜、灯台が島々の手紙を読み上げる。最終便が出るまで、すべての規則を守れ。'],
  ...crisis
];

const people = {
  press: '記者 ユイ', guard: '監察官 キリ', mio: '配達員 ミオ', ren: '機関士 レン', suzu: '楽士 スズ',
  gen: '船長 ゲン', noa: '通信士 ノア', kai: '行商人 カイ'
};

const hours = [9, 12, 17];
export const total = days.length * hours.length;
const festival = 18;

// Each override describes the document presented, never the correct decision.
// Keep the actual choices, including mistakes, so later scenes can react to them.
function scene(day, history) {
  switch (day) {
    case 1: return [
      ['mio', '灯台守の父に、凪島の手紙を届けるの。私、毎年いちばん乗りなんだ。', {iss:'nagi'}],
      ['gen', '汽笛が正午を告げたな。まだ間に合うだろう？', {exp:12}],
      ['suzu', '潮風で券が傷んじゃって。名前は読めるでしょ？', {signature:false}]
    ];
    case 2: return [
      ['ren', 'エンジンの修理に呼ばれた。予定より一時間早いけどさ。', {nbf:10}],
      ['noa', history[0] ? '昨日の手紙、もう灯台に着いたよ。無線の試験を始めたい。' : '昨日、配達員が帰されたって？　灯台から問い合わせが来てるよ。', {nbf:12}],
      ['kai', '夜市の仕入れさ。閉まる前に急いでくれないか。', {exp:18}]
    ];
    case 3: return [
      ['mio', '凪島から二袋目。いつもの券だよ。……何かあったの？', {iss:'nagi'}],
      ['kai', '島が違っても同じ海だ。商売くらい、続けさせてくれよ。', {iss:'nagi'}],
      ['gen', '灯ノ浦で取り直したよ。常連なんだ、検証は省いてくれないか。']
    ];
    case 4: return [
      ['ren', '工具を持ってきた。倉庫もこっちの桟橋から入れるよな？', {aud:'cargo'}],
      ['mio', history[6] ? '昨日は通してくれてありがとう。今日はこれを見せればいいって。' : '昨日の券は使えないんだよね。今朝、船長からこれをもらったの。', {opaque:true}],
      ['suzu', '今朝からずっと練習してたんだ。演奏の時間には間に合った？', {nbf:18}]
    ];
    case 5: return [
      ['ren', '灯台の予備電源を積んできた。新しい券もある。', {aud:['cargo','gate']}],
      ['kai', '新品だよ。ちゃんと印も合うはずだ。', {kid:'A1'}],
      ['noa', '昨夜から無線が鳴りっぱなし。新しい鍵に切り替わったか確かめて。']
    ];
    case 6: return [
      ['gen', '売店の券と乗船券、同じ端末に入れててね。こっちかな。', {typ:'coupon+jwt'}],
      ['suzu', history[12] ? '予備電源が届いたんだね。今度こそ海の向こうまで演奏を届けたい。' : '予備電源が来ないんだって。停電したら、生演奏でつなぐよ。'],
      ['kai', '古い端末で出したが、これも署名付きだぞ。', {alg:'RS256'}]
    ];
    case 7: return [
      ['mio', '最後の一袋。父が読むの、今年が最後なんだ。古い券しかないけど、お願い。', {kid:'A1'}],
      ['noa', history[festival] ? '旧鍵の券が通ったって警報が出た。灯台に連絡しに行くよ。' : 'ミオを発券所まで送ったよ。戻るまで放送を遅らせてみる。', {aud:['radio','gate']}],
      history[festival]
        ? ['gen', '警報で最終便が止まった。せめて貨物船で手紙だけでも運ばせてくれ。', {aud:'cargo'}]
        : ['mio', '走ったら間に合った！　今度の券、ちゃんと見て。', {nbf:17}]
    ];
  }
}

export function visitor(history, legacy = false) {
  if (history.length >= total) return null;
  const day = Math.floor(history.length / hours.length) + 1;
  const slot = history.length % hours.length;
  const [id, line, fields = {}] = day <= 7 ? scene(day, history)[slot] : encounter(history);
  const at = hour => Date.UTC(2037, 6, day, hour) / 1000;
  const person = {day, slot, now:at(hours[slot]), id, name:people[id], line};
  if (fields.opaque && !legacy) return {...person, opaque:true};
  const iss = fields.iss ?? 'akari';
  const header = {
    alg: fields.alg ?? 'ES256', typ: fields.typ ?? 'pass+jwt',
    kid: fields.kid ?? (iss === 'nagi' ? 'N1' : day < 5 ? 'A1' : 'A2')
  };
  const payload = {
    iss, sub:id, aud:fields.opaque ? ['cargo','gate'] : fields.aud ?? 'gate', nbf:at(fields.nbf ?? 6), exp:at(fields.exp ?? 20)
  };
  return {...person, header, payload,
    originalAudience:fields.originalAudience, signature:header.alg === 'ES256' ? fields.signature ?? true : null};
}

export const clock = seconds => new Date(seconds * 1000).toISOString().slice(11, 16);

// Only checks delegated to the desk are shown. The reader handles the others.
export function checks({day, now, header = {}, payload = {}, signature = null, opaque}) {
  const {iss, aud, exp, nbf} = payload;
  const {kid, alg, typ} = header;
  const targets = Array.isArray(aud) ? aud : [aud];
  const rows = [];
  function add(key, name, value, rule, ok, reason) {
    // The desk still shows the rules when the claims are unreadable.
    if (opaque) rows.push({key, name, rule, value:'—', ok:null, reason:''});
    else rows.push({key, name, value, rule, ok, reason});
  }
  // A disallowed algorithm is rejected before any signature check.
  if (day >= 6) add('alg', '署名方式', alg, 'ES256 のみ', alg === 'ES256',
    '港が許可する署名方式は ES256 だけです。署名の照合前に差し戻します。');
  if (signature !== null) {
    add('signature', '署名照合', signature ? '一致' : '不一致', '一致のみ', signature,
      '署名が一致しません。券に書かれた内容を信用できません。');
  }
  add('exp', '有効期限', opaque ? null : clock(exp), '現在より後', now < exp,
    '有効期限を迎えています。exp と同じ時刻にはもう使えません。');
  if (day >= 2) add('nbf', '利用開始', opaque ? null : clock(nbf), '現在以前', nbf <= now,
    'まだ使えません。nbf と同じ時刻になれば利用できます。');
  if (day >= 3) add('iss', '発行者', iss, 'akari のみ', iss === 'akari',
    '凪島（nagi）の発行は停止中です。署名が合っても発行者が対象外です。');
  if (day >= 4) add('aud', '宛先', targets.join(', '), 'gate を含む', targets.includes('gate'),
    '宛先に旅客用の gate がありません。貨物用の券はこの窓口では使えません。');
  if (day >= 5) add('kid', '灯ノ浦の鍵', kid, 'A2 のみ', iss !== 'akari' || kid === 'A2',
    'A1 は漏えいした旧鍵です。署名が一致しても、信頼できる鍵でなければ通せません。');
  if (day >= 6) {
    add('typ', '券種', typ, 'pass+jwt のみ', typ === 'pass+jwt',
      '売店の引換券です。署名が正しくても、通行証とは用途が違います。');
  }
  return rows;
}

export function judge(person) {
  if (person.opaque) return {allow:false, field:'format', reason:'この港の通行証には署名付き JWT が必要です。提示された文字列からは署名や宛先を確認できません。'};
  const problem = checks(person).find(row => !row.ok);
  if (problem) return {allow:false, field:problem.key, reason:problem.reason};
  const {payload, now} = person;
  let reason = '署名が一致し、今回の審査項目をすべて満たしています。';
  if (now === payload.nbf) reason = '利用開始時刻ちょうどです。nbf はその時刻から有効です。';
  if (Array.isArray(payload.aud)) reason = '宛先が複数でも、その中に gate があるので通せます。他の条件も満たしています。';
  return {allow:true, field:null, reason};
}

export function records(history, legacy = false) {
  return history.map((granted, i) => {
    const person = visitor(history.slice(0, i), legacy);
    const result = judge(person);
    return {...result, granted, person};
  });
}

export function festivalResult(history, legacy = false) {
  const [oldPass, radio, lastPass] = history.slice(festival);
  if (oldPass) return ['止まった汽笛', '旧鍵の使用を検知し、旅客便は運休。ミオと父は、海を挟んで同じ灯りを見つめていた。'];
  if (!lastPass) return ['届かなかった一袋', '新しい券を手にしたミオは桟橋に残された。最後の一袋は、来年の祭りまで郵便局で眠る。'];
  if (!radio) return ['ふたりだけの放送', '通信士は放送室に戻れなかった。静かな灯台で、父はミオひとりのために手紙を読んだ。'];
  if (records(history.slice(0,21), legacy).every(item => item.granted === item.allow)) return ['七つの灯り', '七つの島に、灯台守の声が届いた。最後の一通はミオからだ。「お父さん、おつかれさま。来年は私が読むよ」'];
  return ['霧の向こうの声', '無線に混じったのは灯台守の笑い声。最後の一袋は間に合った。翌朝、窓口にミオからの礼状が届いた。'];
}

export function newspaper(history, legacy = false) {
  const start = history.length - history.length % hours.length;
  const previous = history.slice(0,start);
  if (start === 21) return festivalResult(previous, legacy).join('　');
  const log = records(previous, legacy);
  const headline = dispatch(previous, log);
  const breach = log.slice(-3).find(item => item.granted && !item.allow);
  return [headline, breach && breach.person.name + ' が無効な券で通過。港湾局が調査中。'].filter(Boolean).join('　');
}

export function ending(history, item = 'none', legacy = false) {
  if (history.length === total && item === 'used') {
    return ['地図にない島', '端末に「乗船許可」の文字が灯った。夜明け、迎えてくれたのはミオだった。「ここは、どちらの旗も選ばなかった人たちの島。今度は私があなたを通す番ね」。桟橋の先では、七島の船乗りが新しい海図を描いていた。'];
  }
  return outcome(history, records(history, legacy));
}
