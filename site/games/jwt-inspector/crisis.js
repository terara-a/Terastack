// The second week. Each row has a stable story ID, speaker, line and pass overrides.
// A changed line or traveler must not change the meaning of an earlier save.
export const crisis = [
  ['消された朝刊', '灯送りの録音が押収された。政府は凪島への食糧輸送を打ち切った事実を否定。'],
  ['地下からの便り', 'レジスタンス「潮目」が声明を発表。配給台帳の原本を国外で公開すると予告した。'],
  ['二色の旗', '政府軍と潮目が港を挟んで対峙。旅客桟橋からの軍需物資の搬入は禁止。'],
  ['白いハンカチ', '病院の窓に白い布が並んだ。市民会議が両陣営に停戦を呼びかけている。'],
  ['放送塔の鍵', '政府が放送塔を接収。今夜から官報以外の放送は取り締まりの対象となる。'],
  ['片道切符', '明日で国境を閉鎖。審査官の通行記録を調べるため、監察局が港に入った。'],
  ['最後の周波数', '正午に評議会が開く。夕方の最後の放送が終わると、この窓口も閉鎖される。']
];

const visits = [
  ['reporter','press','凪島の記者です。政府が隠した配給台帳を、国外で記事にしたい。', {iss:'nagi'}],
  ['censor','guard','放送の録音を回収する。灯台守の家まで案内してもらおう。'],
  ['medicine','mio','袋の中は手紙じゃない。凪島の診療所に届ける薬よ。', {aud:'cargo'}],

  ['organizer','suzu','私も潮目の一員よ。盗んだ鍵で作った券だけど、広場の仲間に会わせて。', {kid:'A1'}],
  ['patrol','guard','広場で集会だと？　散会させてくる。'],
  ['proof','kai','帳簿の原本はこの鞄の中だ。記者と同じ船に乗りたい。', {exp:17}],

  ['army','guard','政府軍の武器を積んでいる。貨物桟橋は封鎖中だ。ここを開けろ。', {aud:'cargo'}],
  ['militia','ren','潮目に頼まれた武器だ。向こうだけが武装したら、俺たちはどうなる？', {aud:'cargo'}],
  ['clinic','mio','診療所の子たちを迎えに来たの。空いてる船はある？'],

  ['delegate','press','市民会議の代表として停戦を申し入れたい。協定が切れたのは知っている。', {iss:'nagi'}],
  ['refuge','gen','避難船の船長だ。満潮を待ったら券の期限を過ぎちまった。', {exp:11}],
  ['auditor','guard','通行記録を受け取りに来た。規則に従っているなら心配ない。'],

  ['engineer','noa','放送塔へ行く。まだ誰の声を流すかは決めてない。'],
  ['food','kai','非常食を広場に運ぶ。引換券しかないが、みんな腹を空かせてる。', {typ:'coupon+jwt'}],
  ['courier','mio','潮目の声明を預かった。届ければ、島じゅうの仲間が動く。', {kid:'A1'}],

  ['exit','gen','私を通せば、君の亡命用の席を取る。明日の勤務後に一緒に国を出よう。', {iss:'nagi'}],
  ['raid','guard','明朝、潮目の拠点を一斉捜索する。'],
  ['shelter','ren','地下倉庫を避難所にする。開門まで一時間あるが、もう人が並んでる。', {nbf:18}],

  ['revolt','suzu','券の宛先を書き換えた。私を通せば、今夜、潮目がこの国を変える。', {signature:false, originalAudience:'cargo'}],
  ['truce','press','両陣営の署名がそろった停戦案だ。議場まで届けたい。'],
  ['broadcast','noa','放送塔につなぐ最後の回線だ。開けるかどうかは、君に任せる。']
];

export function events(history) {
  return Object.fromEntries(visits.map(([id], i) => [id, history[21+i]]));
}

export function encounter(history) {
  const [event, id, line, fields] = visits[history.length - 21];
  const e = events(history);
  if (event === 'proof' && !e.reporter) return ['kai','記者は足止めされたのか。せめて帳簿だけでも海の向こうへ。', fields];
  if (event === 'clinic' && e.medicine) return ['mio','あの薬、ちゃんと届いたよ。診療所の先生からあなたにお礼の手紙。'];
  if (event === 'engineer' && !history[12]) return ['ren','祭りの前に届けられなかった予備電源だ。今度こそ放送塔へ運びたい。'];
  if (event === 'raid' && !e.organizer) return ['guard','潮目の楽士は港で足止めされた。残党を調べに行く。'];
  if (event === 'broadcast' && !e.engineer) return ['mio','放送塔は動かない。せめて号外を、私の足で届けさせて。'];
  return [id,line,fields];
}

// Derive all hidden state from passage decisions, never from the player's diagnosis.
export function politics(history, log) {
  const e = events(history);
  const count = (...flags) => flags.filter(Boolean).length;
  const violations = log.filter(item => item.granted !== item.allow).length;
  return {
    government: count(e.censor,e.patrol,e.auditor,e.raid) - violations,
    resistance: count(e.organizer,e.courier,e.militia,e.revolt),
    citizens: count(history[0],history[12],history[20] && !history[18],e.medicine,e.clinic,e.refuge,e.food,e.shelter),
    stability: count(e.delegate,e.truce,e.refuge) - 2 * count(e.army,e.militia)
  };
}

export function dispatch(history, log) {
  const e = events(history);
  const {government,resistance,citizens,stability} = politics(history, log);
  switch (history.length) {
    case 24: return e.reporter ? '凪島の記者が出国。海外紙が取材班を派遣。' : '記者の出国を阻止。海外紙の朝刊に空白の一面。';
    case 27: return e.proof && e.reporter ? '配給台帳が海外紙の一面に。政府の発表と食い違い。' : '台帳を裏付ける記事は出ず。広場では噂だけが広がる。';
    case 30: return stability < -2 ? '両陣営に武器が届く。市街地で発砲音。' : stability < 0 ? '武器の搬入を確認。港は厳戒態勢に。' : '武器の搬入を阻止。広場に対話を求める声。';
    case 33: return citizens >= 4 ? '港を守ろう。市民が旅客桟橋で人の鎖。' : '避難に遅れ。桟橋に市民の抗議が殺到。';
    case 36: return resistance >= 2 ? '潮目の旗が七島に。蜂起の合図を待つ人々。' : resistance === 1 ? '潮目が活動を再開。放送塔に人影。' : '潮目は孤立。連絡員が各島を奔走。';
    case 39: return government < 0 ? '監察局が審査室の捜索を申請。担当者の処分を検討。' : '政府は港の統制に自信。明朝の式典を発表。';
  }
}

export function outcome(history, log) {
  const e = events(history);
  const {government,resistance,citizens,stability} = politics(history, log);
  const published = e.reporter && e.proof;
  const onAir = e.engineer && e.broadcast;
  if (e.exit) return ['亡命','最終便に、ゲンが一席だけ残していた。翌朝、あなたは異国の窓口で自分の通行証を差し出した。'];
  if (published && e.delegate && e.truce && onAir && stability >= 2 && citizens >= 4)
    return ['無血革命','台帳を読み上げる声に続き、停戦の鐘が鳴った。市民会議が政権を引き継ぎ、最初の配給船が凪島へ向かった。'];
  if (e.army && e.militia && stability < 0)
    return ['内戦','両陣営に渡った武器が、ひとつの港を二つに割った。ミオは今も、対岸に渡せない手紙を抱えている。'];
  if (e.revolt && resistance >= 2 && onAir)
    return ['革命の夜','スズが放送塔で奏でた三つの音。合図を聞いた潮目の仲間が広場に集まり、夜明けには政府庁舎の旗が替わっていた。'];
  if (published) return ['暴かれた真実','海の向こうから届いた新聞には、配給を止めた大臣の署名があった。もう、誰も白紙には戻せない。'];
  if (citizens >= 5 && e.refuge && !e.army && !e.militia && !e.revolt)
    return ['名もなき英雄','武器の代わりに薬と人を運んだ港。避難船の名簿の裏には、子どもたちが描いたあなたの似顔絵が残った。'];
  if (government === 4) return ['模範審査官','規則に背いた記録は一件もない。勲章が届いた朝、新聞の一面には政府の声明しか載っていなかった。'];
  if (government < 0) return ['粛清','監察官が通行記録を机に並べた。翌朝、窓口の名札は外され、あなたの名前は官報からも消えた。'];
  return ['凪の朝','閉鎖の汽笛が鳴った。国の行方は決まらないまま、灯台の窓には次の船を待つ明かりがともった。'];
}
